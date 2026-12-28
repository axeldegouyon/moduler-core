import { removeCustomerAccountWorkflow } from "@medusajs/medusa/core-flows";
import type { CustomerDTO, MedusaContainer } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { ERASED } from "../../lib/subject";
import type SubscriptionsModuleService from "../../modules/subscriptions/service";
import type { SavedCards } from "../payments/saved-cards";
import type { PrivacyService } from "../privacy/privacy-service";
import type { Subscriptions } from "../subscriptions/subscriptions";
import type { Accounts } from "./accounts";

const PAGE = 500;

/** Someone the store knows, as a customer or as an operator. */
interface Person {
  id: string;
  email: string;
  name: string;
  /** What they are: a customer, a guest who bought without an account, or the role of an operator. */
  kind: string;
}

interface Dependencies {
  container: MedusaContainer;
  accounts: Pick<Accounts, "list" | "remove">;
  subscriptionStore: Pick<SubscriptionsModuleService, "listSubscriptions">;
  subscriptions: Pick<Subscriptions, "cancel">;
  cards: Pick<SavedCards, "list" | "remove">;
  privacy: Pick<PrivacyService, "eraseNow">;
}

/** Lists and removes the customers and the operators, for the commands of a server. */
export class People {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns The operators, then the customers. */
  async list(): Promise<Person[]> {
    const operators = await this.deps.accounts.list();
    const customers: CustomerDTO[] = [];
    for (;;) {
      const page = await this.customers().listCustomers(
        {},
        { take: PAGE, skip: customers.length, order: { id: "ASC" } },
      );
      customers.push(...page);
      if (page.length < PAGE) break;
    }
    return [
      ...operators.map(({ id, email, first_name, last_name, role, status }) => ({
        ...{ id, email, name: nameOf(first_name, last_name) },
        kind: status === "ACTIVE" ? role.toLowerCase() : `${role.toLowerCase()} (invited)`,
      })),
      ...customers
        .filter(({ email }) => !email.endsWith(ERASED))
        .map(({ id, email, first_name, last_name, has_account }) => ({
          ...{ id, email, name: nameOf(first_name, last_name) },
          kind: has_account ? "customer" : "guest",
        })),
    ];
  }

  /**
   * Remove someone. A customer loses their account, their cards and their subscriptions, and the
   * store keeps their orders; an operator loses the admin.
   *
   * @param name Their id or their email.
   * @param isErased Whether everything that names them goes too. For a customer only.
   * @returns What was done.
   * @throws {MedusaError} If nobody has this name, two people do, or the store needs them.
   */
  async remove(name: string, isErased: boolean): Promise<string> {
    const wanted = name.toLowerCase();
    const operator = (await this.deps.accounts.list()).find(
      ({ id, email }) => id === name || email === wanted,
    );
    const customers = await this.customers().listCustomers({
      $or: [{ id: name }, { email: wanted }],
    } as never);
    if (operator && customers.length > 0) {
      const ids = [operator.id, ...customers.map(({ id }) => id)].join(", ");
      throw refusal(`${name} is an operator and a customer. Give one of these ids: ${ids}`);
    }
    if (operator) {
      if (isErased) throw refusal(`${operator.email} is an operator: remove them without erasing`);
      await this.deps.accounts.remove(operator.id, null);
      return `The operator ${operator.email} is removed`;
    }
    const [customer] = customers;
    if (!customer || customer.email.endsWith(ERASED)) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, `Nobody has the id or the email ${name}`);
    }
    if (isErased) {
      await this.deps.privacy.eraseNow(customer.email);
      return `The data of ${customer.email} is erased; the orders stay, as the law asks`;
    }
    for (const { id } of customers) await this.removeCustomer(id);
    return `The customer ${customer.email} is removed, with their subscriptions; the orders stay`;
  }

  /** @param id A customer. */
  private async removeCustomer(id: string): Promise<void> {
    const { container, subscriptionStore, subscriptions, cards } = this.deps;
    const active = await subscriptionStore.listSubscriptions({
      customer_id: id,
      status: ["ACTIVE", "PAUSED"],
    });
    for (const subscription of active) await subscriptions.cancel(subscription);
    for (const card of await cards.list(id)) await cards.remove(id, card.id);
    await removeCustomerAccountWorkflow(container).run({ input: { customerId: id } });
  }

  private customers() {
    return this.deps.container.resolve(Modules.CUSTOMER);
  }
}

/** @returns The names of someone, on one line. */
const nameOf = (...names: (string | null | undefined)[]): string => names.filter(Boolean).join(" ");

/** @param message Why it cannot be done. @returns The refusal. */
const refusal = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message);

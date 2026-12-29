import type { Features } from "../features.js";
import type { Db } from "../platform/database.js";
import { notAllowed, notFound } from "../platform/errors.js";
import { ERASED } from "../platform/subject.js";

/** Someone the store knows, as a customer or as an operator. */
interface Person {
  id: string;
  email: string;
  name: string;
  /** A customer, a guest who bought without an account, or the role of an operator. */
  kind: string;
}

/** Lists and removes the customers and the operators, for the commands of a server. */
export class PeopleCommands {
  /** @param db The database. @param features The services. */
  constructor(
    private readonly db: Db,
    private readonly features: Features,
  ) {}

  /** @returns The operators, then the customers. */
  async list(): Promise<Person[]> {
    const [operators, customers] = await Promise.all([
      this.features.operators.list(),
      this.#customers().orderBy("email").execute(),
    ]);
    return [
      ...operators.map(({ id, email, name, role, status }) => {
        const kind = (role ?? "no role").toLowerCase();
        return { id, email, name, kind: status === "ACTIVE" ? kind : `${kind} (invited)` };
      }),
      ...customers.map(({ id, email, first_name, last_name, has_account }) => ({
        ...{ id, email, name: [first_name, last_name].filter(Boolean).join(" ") },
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
   * @throws {StoreError} If nobody has this name, two people do, or the store needs them.
   */
  async remove(name: string, isErased: boolean): Promise<string> {
    const { operators, customerRemoval, privacy } = this.features;
    const wanted = name.toLowerCase();
    const operator = (await operators.list()).find(
      ({ id, email }) => id === name || email === wanted,
    );
    const customer = await this.#customers()
      .where((row) => row.or([row("id", "=", name), row("email", "=", wanted)]))
      .executeTakeFirst();
    if (operator && customer) {
      const ids = `${operator.id}, ${customer.id}`;
      throw notAllowed(`${name} is an operator and a customer. Give one of these ids: ${ids}`);
    }
    if (operator) {
      if (isErased) {
        throw notAllowed(`${operator.email} is an operator: remove them without erasing`);
      }
      await operators.remove(operator.id, null);
      return `The operator ${operator.email} is removed`;
    }
    if (!customer) throw notFound(`Nobody has the id or the email ${name}`);
    if (isErased) {
      await privacy.eraseNow(customer.email);
      return `The data of ${customer.email} is erased; the orders stay, as the law asks`;
    }
    await customerRemoval.remove(customer.id);
    return `The customer ${customer.email} is removed, with their subscriptions; the orders stay`;
  }

  /** @returns The customers who did not leave. */
  #customers() {
    return this.db
      .selectFrom("customer")
      .select(["id", "email", "first_name", "last_name", "has_account"])
      .where("deleted_at", "is", null)
      .where("email", "not like", `%${ERASED}`);
  }
}

import type { MedusaContainer, UserDTO } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { createUsersWorkflow, updateUsersWorkflow } from "@medusajs/medusa/core-flows";
import type { StoreFileInputOf, StoreFileOf } from "@moduler/config";
import type AccountsModuleService from "../../modules/accounts/service";
import { PASSWORD_PROVIDER } from "../accounts/accounts";
import type { Count } from "./catalog-import";

type FileOperator = StoreFileOf<"account">["operators"][number];

interface Dependencies {
  container: MedusaContainer;
  store: Pick<AccountsModuleService, "listOperatorAccounts" | "createOperatorAccounts" | "change">;
}

/** Moves the people who use the admin between two stores, with the hash of their password. */
export class OperatorsTransfer {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Read the operators.
   *
   * @param leftOut Receives those who have no password yet.
   * @returns The operators, by email.
   */
  async export(leftOut: string[]): Promise<NonNullable<StoreFileInputOf<"account">["operators"]>> {
    const { store } = this.deps;
    const accounts = await store.listOperatorAccounts({}, { order: { email: "ASC" } });
    const users = new Map((await this.users()).map((user) => [user.id, user]));
    const hashes = await this.hashes([...users.values()].map((user) => user.email));
    return accounts.flatMap(({ email, user_id, role, phone }) => {
      const user = users.get(user_id ?? "");
      const passwordHash = user && hashes.get(user.email);
      if (!passwordHash) {
        leftOut.push(`Left out of operators: ${email} (they have no password yet)`);
        return [];
      }
      const { first_name, last_name } = user;
      return {
        email,
        firstName: first_name ?? "",
        lastName: last_name ?? "",
        phone: phone ?? "",
        ...{ role, passwordHash },
      };
    });
  }

  /**
   * Add operators, or update the name and the phone of those that the store has. They keep their
   * role and their password: a file that somebody else wrote must not open the admin.
   *
   * @param operators The operators of a file.
   * @param leftOut Receives those who did not get what the file says.
   * @returns How many were created and updated.
   * @throws {MedusaError} If the store refuses one.
   */
  async import(operators: readonly FileOperator[], leftOut: string[]): Promise<Count> {
    const count: Count = { created: 0, updated: 0 };
    if (operators.length === 0) return count;
    const accounts = await this.deps.store.listOperatorAccounts({
      email: operators.map(({ email }) => email),
    });
    const users = new Set((await this.users()).map(({ email }) => email.toLowerCase()));
    for (const operator of operators) {
      const { email, role } = operator;
      const account = accounts.find((one) => one.email === email);
      if (account?.user_id) {
        await this.update(operator, { id: account.id, userId: account.user_id });
        if (account.role !== role) {
          leftOut.push(`The operator ${email} keeps the role ${account.role}, not ${role}`);
        }
        count.updated += 1;
      } else if (account || users.has(email)) {
        leftOut.push(`The operator ${email} is left as they are: they have an account to finish`);
      } else {
        await this.create(operator);
        count.created += 1;
      }
    }
    return count;
  }

  /** Create someone who signs in with the password that they have. */
  private async create({
    email,
    passwordHash,
    role,
    phone,
    ...names
  }: FileOperator): Promise<void> {
    const { container, store } = this.deps;
    const { result } = await createUsersWorkflow(container).run({
      input: { users: [{ email, first_name: names.firstName, last_name: names.lastName }] },
    });
    const [{ id }] = result as [UserDTO];
    try {
      await container.resolve(Modules.AUTH).createAuthIdentities({
        provider_identities: [
          {
            provider: PASSWORD_PROVIDER,
            entity_id: email,
            provider_metadata: { password: passwordHash },
          },
        ],
        app_metadata: { user_id: id },
      });
    } catch (error) {
      await container.resolve(Modules.USER).deleteUsers([id]);
      // An identity without a user is what is left of an account that was removed by hand.
      const message = `The operator ${email} cannot be created: ${(error as Error).message}`;
      throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
    }
    await store.createOperatorAccounts({ user_id: id, email, role, phone: phone || null });
  }

  /** Update what the file says of someone, and nothing about what they may do. */
  private async update(
    { firstName, lastName, phone }: FileOperator,
    { id, userId }: { id: string; userId: string },
  ): Promise<void> {
    const { container, store } = this.deps;
    if (phone) await store.change(id, { phone }, null);
    if (!firstName && !lastName) return;
    const names = {
      ...(firstName && { first_name: firstName }),
      ...(lastName && { last_name: lastName }),
    };
    await updateUsersWorkflow(container).run({ input: { updates: [{ id: userId, ...names }] } });
  }

  /** @param emails The emails that sign in. @returns The hash of their passwords, by email. */
  private async hashes(emails: string[]): Promise<Map<string, string>> {
    const identities = await this.deps.container
      .resolve(Modules.AUTH)
      .listProviderIdentities({ provider: PASSWORD_PROVIDER, entity_id: emails } as never);
    return new Map(
      identities.flatMap(({ entity_id, provider_metadata }) => {
        const password = provider_metadata?.password;
        return typeof password === "string" ? [[entity_id, password] as const] : [];
      }),
    );
  }

  private users(): Promise<UserDTO[]> {
    return this.deps.container.resolve(Modules.USER).listUsers({});
  }
}

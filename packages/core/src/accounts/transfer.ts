import type { StoreFileInputOf, StoreFileOf } from "../platform/store-file.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db } from "../platform/database.js";
import type { Operators } from "./operators.js";

type FileOperator = StoreFileOf<"account">["operators"][number];

/** Moves the people who work in the admin between two stores, with the hash of their password. */
export class OperatorsTransfer {
  /** @param deps The database and the operators. */
  constructor(
    private readonly deps: { db: Db; changes: Changes; operators: Pick<Operators, "add"> },
  ) {}

  /**
   * Read the operators.
   *
   * @param leftOut Receives those who have no password yet.
   * @returns The operators, by email.
   */
  async export(leftOut: string[]): Promise<NonNullable<StoreFileInputOf<"account">["operators"]>> {
    const rows = await this.#read();
    return rows.flatMap(({ email, name, phone, role, password }) => {
      if (!password || !role) {
        leftOut.push(`Left out of operators: ${email} (they have no password yet)`);
        return [];
      }
      return [{ email, name, phone: phone ?? "", role, passwordHash: password }];
    });
  }

  /**
   * Add operators, or update the name and the phone of those that the store has. They keep their
   * role and their password: a file that somebody else wrote must not open the admin.
   *
   * @param people The operators of a file.
   * @param leftOut Receives those who did not get what the file says.
   * @returns How many were created and updated.
   */
  async import(
    people: readonly FileOperator[],
    leftOut: string[],
  ): Promise<{ created: number; updated: number }> {
    const count = { created: 0, updated: 0 };
    if (people.length === 0) return count;
    const known = new Map(
      (await this.#read(people.map(({ email }) => email))).map((row) => [row.email, row]),
    );
    await this.deps.changes.run(async (db) => {
      for (const { email, name, phone, role, passwordHash } of people) {
        const operator = known.get(email);
        if (!operator) {
          const person = { email, name: name || email.split("@")[0]!, phone: phone || null, role };
          await this.deps.operators.add(db, person, passwordHash);
          count.created += 1;
        } else if (!operator.password) {
          leftOut.push(`The operator ${email} is left as they are: they have an account to finish`);
        } else {
          if (operator.role !== role) {
            leftOut.push(`The operator ${email} keeps the role ${operator.role}, not ${role}`);
          }
          await db
            .updateTable("operator")
            .set({ ...(name && { name }), ...(phone && { phone }), updated_at: new Date() })
            .where("id", "=", operator.id)
            .execute();
          count.updated += 1;
        }
      }
    });
    return count;
  }

  /** @param emails Only these ones; everybody by default. @returns The operators, by email. */
  #read(emails?: readonly string[]) {
    return this.deps.db
      .selectFrom("operator")
      .leftJoin("operator_credential as credential", (join) =>
        join
          .onRef("credential.operator_id", "=", "operator.id")
          .on("credential.password", "is not", null),
      )
      .select(["operator.id", "email", "name", "phone", "role", "credential.password"])
      .$if(emails !== undefined, (query) => query.where("email", "=", anyOf(emails!)))
      .orderBy("email")
      .execute();
  }
}

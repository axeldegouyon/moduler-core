import type { ConsentPurpose, StoreConfig } from "@moduler/contracts";
import { anyOf, type Db } from "../platform/database.js";
import { newId } from "../platform/ids.js";

const DAY_MS = 86_400_000;

/** What someone accepts or refuses. */
export interface ConsentChoice {
  subjectId: string;
  customerId?: string | null;
  policyVersion: string;
  purposes: Readonly<Record<ConsentPurpose, boolean>>;
}

/** What the visitors accepted. Each choice is a proof, so it is added and never changed. */
export class Consents {
  /** @param deps The database, and how long a consent is valid. */
  constructor(private readonly deps: { db: Db; config: Pick<StoreConfig, "consent"> }) {}

  /** @param choice What someone chose. */
  async record(choice: ConsentChoice): Promise<void> {
    const recorded_at = new Date();
    const purposes = Object.entries(choice.purposes) as [ConsentPurpose, boolean][];
    await this.deps.db
      .insertInto("consent_record")
      .values(
        purposes.map(([purpose, granted]) => ({
          ...{ id: newId("consent"), purpose, granted, recorded_at },
          subject_id: choice.subjectId,
          customer_id: choice.customerId ?? null,
          policy_version: choice.policyVersion,
        })),
      )
      .execute();
  }

  /**
   * Tell whether someone consents to something.
   *
   * @param subject Who. What their browser said counts first, then what the customer said elsewhere.
   * @param purpose What for.
   * @returns False when they never said so, or too long ago.
   */
  async allows(
    { subjectId, customerId }: { subjectId: string; customerId?: string | null },
    purpose: ConsentPurpose,
  ): Promise<boolean> {
    const last = async (column: "subject_id" | "customer_id", id: string) =>
      this.deps.db
        .selectFrom("consent_record")
        .select(["granted", "recorded_at"])
        .where(column, "=", id)
        .where("purpose", "=", purpose)
        .orderBy("recorded_at", "desc")
        .limit(1)
        .executeTakeFirst();
    const record =
      (await last("subject_id", subjectId)) ??
      (customerId ? await last("customer_id", customerId) : undefined);
    if (!record?.granted) return false;
    const { validDays } = this.deps.config.consent;
    return record.recorded_at.getTime() + validDays * DAY_MS > Date.now();
  }

  /** @param db The transaction that erases someone. @param customerIds Whose proofs keep no name. */
  async forget(db: Db, customerIds: readonly string[]): Promise<void> {
    await db
      .updateTable("consent_record")
      .set({ customer_id: null })
      .where("customer_id", "=", anyOf(customerIds))
      .execute();
  }

  /** @param before Delete the proofs that are older. */
  async purge(before: Date): Promise<void> {
    await this.deps.db.deleteFrom("consent_record").where("recorded_at", "<", before).execute();
  }
}

import type { Db } from "../platform/database.js";
import type { Changes } from "../platform/changes.js";
import { notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { touchProducts } from "../tags/index.js";

/** A claim that someone writes. */
export interface ClaimInput {
  product_id: string;
  locale: string;
  claim_text: string;
  evidence_ref: string | null;
}

/** What a store claims about its products. Nobody reads a claim before an operator approved it. */
export class Claims {
  /** @param deps The database and its changes. */
  constructor(private readonly deps: { db: Db; changes: Changes }) {}

  /** @param productId A product. @returns Its claims, by language. */
  list(productId: string) {
    return this.deps.db
      .selectFrom("approved_claim")
      .selectAll()
      .where("product_id", "=", productId)
      .orderBy("locale")
      .orderBy("claim_text")
      .execute();
  }

  /**
   * Add claims that wait for their approval. One that is already there is left as it is.
   *
   * @param claims The claims.
   * @param db A transaction, if there is one.
   * @returns How many were added.
   */
  async add(claims: readonly ClaimInput[], db: Db = this.deps.db): Promise<number> {
    if (claims.length === 0) return 0;
    const known = await db
      .selectFrom("approved_claim")
      .select(["product_id", "locale", "claim_text"])
      .where("product_id", "in", [...new Set(claims.map(({ product_id }) => product_id))])
      .execute();
    const missing = claims.filter(
      (claim) =>
        !known.some(
          (row) =>
            row.product_id === claim.product_id &&
            row.locale === claim.locale &&
            row.claim_text === claim.claim_text,
        ),
    );
    if (missing.length > 0) {
      await db
        .insertInto("approved_claim")
        .values(missing.map((claim) => ({ id: newId("claim"), ...claim })))
        .execute();
    }
    return missing.length;
  }

  /**
   * Show a claim to the visitors.
   *
   * @param id The claim.
   * @param operatorId Who approves it.
   * @throws {StoreError} If nothing proves it.
   */
  async approve(id: string, operatorId: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      const claim = await db
        .selectFrom("approved_claim")
        .selectAll()
        .where("id", "=", id)
        .forUpdate()
        .executeTakeFirst();
      if (!claim) throw notFound("Unknown claim");
      if (!claim.evidence_ref?.trim()) {
        throw notAllowed("A claim needs an evidence reference before it can be approved");
      }
      await db
        .updateTable("approved_claim")
        .set({ approved_by: operatorId, approved_at: new Date() })
        .where("id", "=", id)
        .execute();
      await touchProducts(db, [claim.product_id]);
    });
  }

  /**
   * Change a claim, which hides it until somebody approves it again.
   *
   * @param id The claim.
   * @param changes Its new text or evidence.
   */
  async edit(
    id: string,
    changes: { claim_text?: string; evidence_ref?: string | null },
  ): Promise<void> {
    await this.deps.changes.run(async (db) => {
      const row = await db
        .updateTable("approved_claim")
        .set({ ...changes, approved_by: null, approved_at: null })
        .where("id", "=", id)
        .returning("product_id")
        .executeTakeFirst();
      if (!row) throw notFound("Unknown claim");
      await touchProducts(db, [row.product_id]);
    });
  }

  /** @param id The claim to delete. */
  async remove(id: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      const row = await db
        .deleteFrom("approved_claim")
        .where("id", "=", id)
        .returning("product_id")
        .executeTakeFirst();
      if (!row) throw notFound("Unknown claim");
      await touchProducts(db, [row.product_id]);
    });
  }
}

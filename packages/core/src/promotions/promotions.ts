import { randomBytes } from "node:crypto";
import { roundMoney } from "@moduler/config";
import { sql } from "kysely";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, isDuplicate } from "../platform/database.js";
import { conflict, invalid, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { PromotionCodeRecord, PromotionRecord } from "./evaluate.js";

const DAY_MS = 86_400_000;
/** The random part of a code: ten letters and digits, which nobody guesses. */
const CODE_BYTES = 5;

/** What an operator says of a promotion. */
export interface PromotionInput {
  name: string;
  status: "DRAFT" | "ACTIVE";
  kind: "PERCENT" | "FIXED";
  value: number;
  /** Only for a fixed amount. */
  currency_code: string | null;
  applies_to: "ITEMS" | "SHIPPING";
  /** It needs no code. */
  is_automatic: boolean;
  minimum_amount: number | null;
  minimum_currency: string | null;
  starts_at: Date | null;
  ends_at: Date | null;
  usage_limit: number | null;
  /** What it is limited to; nothing for the whole store. */
  product_ids: string[];
  category_ids: string[];
}

/** What an operator says of a code. */
export interface CodeInput {
  code: string;
  usage_limit?: number | null;
  expires_at?: Date | null;
  affiliate_id?: string | null;
  recipient_email?: string | null;
  reason?: string | null;
}

/** The promotions and their codes. */
export class Promotions {
  /** @param deps The database and its changes. */
  constructor(private readonly deps: { db: Db; changes: Changes }) {}

  /**
   * List the promotions, the last one first.
   *
   * @param page Which ones.
   * @returns The promotions with the number of their codes, and how many there are.
   */
  async list({ q, limit, offset }: { q?: string; limit: number; offset: number }) {
    const { db } = this.deps;
    const found = db
      .selectFrom("promotion")
      .$if(Boolean(q), (query) =>
        query.where((row) =>
          row.or([
            sql<boolean>`strpos(lower(promotion.name), lower(${q})) > 0`,
            row.exists(
              row
                .selectFrom("promotion_code")
                .select("promotion_code.id")
                .whereRef("promotion_id", "=", "promotion.id")
                .where("code", "=", q!.toUpperCase()),
            ),
          ]),
        ),
      );
    const [promotions, { count }] = await Promise.all([
      found
        .selectAll("promotion")
        .select((row) => [
          row
            .selectFrom("promotion_code")
            .select(sql<number>`count(*)`.as("count"))
            .whereRef("promotion_id", "=", "promotion.id")
            .as("codes"),
          row
            .selectFrom("promotion_code")
            .select(sql<string | null>`min(code)`.as("code"))
            .whereRef("promotion_id", "=", "promotion.id")
            .where("recipient_email", "is", null)
            .as("code"),
        ])
        .orderBy("created_at", "desc")
        .limit(limit)
        .offset(offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    return { promotions, count };
  }

  /** @param id A promotion. @returns It, with what it is limited to. */
  async read(id: string) {
    const { db } = this.deps;
    const [promotion, targets] = await Promise.all([
      db.selectFrom("promotion").selectAll().where("id", "=", id).executeTakeFirst(),
      db
        .selectFrom("promotion_target")
        .select(["product_id", "category_id"])
        .where("promotion_id", "=", id)
        .execute(),
    ]);
    if (!promotion) throw notFound("Unknown promotion");
    return {
      ...promotion,
      products: targets.flatMap(({ product_id }) => (product_id ? [{ product_id }] : [])),
      category_ids: targets.flatMap(({ category_id }) => category_id ?? []),
    };
  }

  /**
   * Create a promotion, or change one.
   *
   * @param id The promotion; null for a new one.
   * @param input What the operator says.
   * @returns Its id.
   */
  async save(id: string | null, input: PromotionInput): Promise<string> {
    const { product_ids, category_ids, ...values } = input;
    if (values.kind === "PERCENT") {
      if (values.value > 100) throw invalid("A discount cannot be above 100 %");
      values.currency_code = null;
    } else {
      if (!values.currency_code) throw invalid("A fixed amount needs a currency");
      values.value = roundMoney(values.value, values.currency_code);
    }
    if ((values.minimum_amount === null) !== (values.minimum_currency === null)) {
      throw invalid("A minimum needs an amount and a currency");
    }
    if (values.starts_at && values.ends_at && values.ends_at <= values.starts_at) {
      throw invalid("A promotion must end after it starts");
    }
    return this.deps.changes.run(async (db) => {
      const own = id ?? newId("promo");
      if (id) {
        const { numUpdatedRows } = await db
          .updateTable("promotion")
          .set({ ...values, updated_at: new Date() })
          .where("id", "=", id)
          .executeTakeFirst();
        if (!numUpdatedRows) throw notFound("Unknown promotion");
        await db.deleteFrom("promotion_target").where("promotion_id", "=", id).execute();
      } else {
        await db
          .insertInto("promotion")
          .values({ id: own, ...values })
          .execute();
      }
      const targets = [
        ...[...new Set(product_ids)].map((product_id) => ({ product_id })),
        ...[...new Set(category_ids)].map((category_id) => ({ category_id })),
      ].map((target) => ({ id: newId("target"), promotion_id: own, ...target }));
      if (targets.length > 0) await db.insertInto("promotion_target").values(targets).execute();
      return own;
    });
  }

  /** @param id The promotion to delete, with its codes. The orders keep what it took off. */
  async remove(id: string): Promise<void> {
    const { numDeletedRows } = await this.deps.db
      .deleteFrom("promotion")
      .where("id", "=", id)
      .executeTakeFirst();
    if (!numDeletedRows) throw notFound("Unknown promotion");
  }

  /**
   * List the codes of a promotion, the last one first.
   *
   * @param promotionId The promotion.
   * @param page Which ones.
   * @returns The codes, and how many there are.
   */
  async codes(
    promotionId: string,
    { q, limit, offset }: { q?: string; limit: number; offset: number },
  ): Promise<{ codes: PromotionCodeRecord[]; count: number }> {
    const found = this.deps.db
      .selectFrom("promotion_code")
      .where("promotion_id", "=", promotionId)
      .$if(Boolean(q), (query) =>
        query.where((row) =>
          row.or([
            row("code", "=", q!.toUpperCase()),
            row("recipient_email", "=", q!.toLowerCase()),
          ]),
        ),
      );
    const [codes, { count }] = await Promise.all([
      found
        .selectAll()
        .orderBy("created_at", "desc")
        .orderBy("id")
        .limit(limit)
        .offset(offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    return { codes, count };
  }

  /**
   * Add a code to a promotion.
   *
   * @param promotionId The promotion.
   * @param input The code.
   * @param db A transaction, if there is one.
   * @returns The code.
   * @throws {StoreError} If another promotion has it.
   */
  async addCode(
    promotionId: string,
    input: CodeInput,
    db: Db = this.deps.db,
  ): Promise<PromotionCodeRecord> {
    const code = codeOf(input.code);
    try {
      return await db
        .insertInto("promotion_code")
        .values({
          id: newId("code"),
          promotion_id: promotionId,
          code,
          usage_limit: input.usage_limit ?? null,
          expires_at: input.expires_at ?? null,
          affiliate_id: input.affiliate_id ?? null,
          recipient_email: input.recipient_email?.trim().toLowerCase() || null,
          reason: input.reason ?? null,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    } catch (error) {
      if (isDuplicate(error)) throw conflict(`The code ${code} already exists`);
      throw error;
    }
  }

  /** @param id The code to delete. */
  async removeCode(id: string): Promise<void> {
    const { numDeletedRows } = await this.deps.db
      .deleteFrom("promotion_code")
      .where("id", "=", id)
      .executeTakeFirst();
    if (!numDeletedRows) throw notFound("Unknown code");
  }

  /**
   * Give one person a code that works once.
   *
   * @param name The promotion that it gives, by its name or by one of its codes.
   * @param recipient Whose code it is, and why they get it.
   * @param days How long it lasts.
   * @param db A transaction, if there is one.
   * @returns The code.
   */
  async issue(
    name: string,
    recipient: { email: string; reason: string },
    days: number,
    db: Db = this.deps.db,
  ): Promise<string> {
    const promotion = await this.find(name, db);
    if (!promotion) throw notFound(`No promotion ${name}`);
    const start = name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .slice(0, 30);
    const { code } = await this.addCode(
      promotion.id,
      {
        code: `${start}-${randomBytes(CODE_BYTES).toString("hex")}`,
        usage_limit: 1,
        expires_at: new Date(Date.now() + days * DAY_MS),
        recipient_email: recipient.email,
        reason: recipient.reason,
      },
      db,
    );
    return code;
  }

  /** @param name The name of a promotion, or one of its codes. @param db The database. @returns It, if there is one. */
  find(name: string, db: Db = this.deps.db): Promise<PromotionRecord | undefined> {
    return db
      .selectFrom("promotion")
      .selectAll()
      .where((row) =>
        row.or([
          row(sql<string>`upper(name)`, "=", name.trim().toUpperCase()),
          row(
            "id",
            "in",
            row
              .selectFrom("promotion_code")
              .select("promotion_id")
              .where("code", "=", name.trim().toUpperCase()),
          ),
        ]),
      )
      .orderBy("created_at")
      .limit(1)
      .executeTakeFirst();
  }

  /**
   * Count the use of promotions by an order, and refuse the one that is used up.
   *
   * @param db The transaction of the order. It locks the promotion until its end.
   * @param codeId The code, if there is one.
   * @param promotionIds Every promotion that lowers the price.
   * @throws {StoreError} If someone else took the last use meanwhile.
   */
  async use(db: Db, codeId: string | null, promotionIds: readonly string[]): Promise<void> {
    if (promotionIds.length > 0) {
      const used = await db
        .updateTable("promotion")
        .set({ used: sql`used + 1` })
        .where("id", "=", anyOf(promotionIds))
        .where((row) =>
          row.or([row("usage_limit", "is", null), row("used", "<", row.ref("usage_limit"))]),
        )
        .returning("id")
        .execute();
      if (used.length < new Set(promotionIds).size) throw conflict("The promotion is used up");
    }
    if (!codeId) return;
    const { numUpdatedRows } = await db
      .updateTable("promotion_code")
      .set({ used: sql`used + 1` })
      .where("id", "=", codeId)
      .where((row) =>
        row.or([row("usage_limit", "is", null), row("used", "<", row.ref("usage_limit"))]),
      )
      .executeTakeFirst();
    if (!numUpdatedRows) throw conflict("This code was already used");
  }

  /**
   * Give back the uses of an order that is cancelled, so that its customer can buy again.
   *
   * @param db The transaction.
   * @param orderId The order.
   */
  async giveBack(db: Db, orderId: string): Promise<void> {
    const rows = await db
      .selectFrom("order_discount")
      .select(["promotion_id", "promotion_code_id"])
      .where("order_id", "=", orderId)
      .execute();
    const lower = { used: sql<number>`greatest(used - 1, 0)` };
    const promotions = rows.flatMap(({ promotion_id }) => promotion_id ?? []);
    const codes = rows.flatMap(({ promotion_code_id }) => promotion_code_id ?? []);
    if (promotions.length > 0) {
      await db.updateTable("promotion").set(lower).where("id", "=", anyOf(promotions)).execute();
    }
    if (codes.length > 0) {
      await db.updateTable("promotion_code").set(lower).where("id", "=", anyOf(codes)).execute();
    }
  }

  /** @param db The transaction that erases someone. @param email Their address, which their codes forget. */
  async forget(db: Db, email: string): Promise<void> {
    await db
      .updateTable("promotion_code")
      .set({ recipient_email: null })
      .where("recipient_email", "=", email)
      .execute();
  }

  /** @param before Delete the codes given to one person that ended before then. */
  async purge(before: Date): Promise<void> {
    await this.deps.db
      .deleteFrom("promotion_code")
      .where("reason", "is not", null)
      .where("expires_at", "<", before)
      .execute();
  }
}

/** @param text What someone typed. @returns The code, as the store writes it. */
export function codeOf(text: string): string {
  const code = text.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_-]{1,62}$/.test(code)) {
    throw invalid("A code has letters, digits, - and _ only");
  }
  return code;
}

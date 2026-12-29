import type { StoreConfig } from "@moduler/config";
import type { AffiliateAccount } from "@moduler/config/shop";
import type { Selectable } from "kysely";
import { sql } from "kysely";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, isDuplicate } from "../platform/database.js";
import { conflict, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { SignedLinks } from "../platform/links.js";
import type { Payouts } from "./payouts.js";
import type { AffiliateTable } from "./tables.js";

export type AffiliateRecord = Selectable<AffiliateTable>;

/** What an operator says of an affiliate. */
export interface AffiliateInput {
  handle: string;
  display_name: string;
  contact_email: string;
  commission_rate?: number;
  status?: AffiliateRecord["status"];
  /** The promotion codes that credit them. */
  codes?: string[];
}

/** The affiliates see their last commissions, not a whole life of them. */
const MAX_COMMISSIONS = 100;

interface Dependencies {
  db: Db;
  changes: Changes;
  payouts: Pick<Payouts, "methods">;
  links: Pick<SignedLinks, "storeUrl">;
  config: Pick<StoreConfig, "affiliates" | "flags">;
}

/** The people who bring customers. */
export class Affiliates {
  /** @param deps The database, the payouts and the settings. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns Every affiliate, with their codes and what the store owes them. */
  async list() {
    const { db } = this.deps;
    const [affiliates, codes, owed] = await Promise.all([
      db.selectFrom("affiliate").selectAll().orderBy("display_name").execute(),
      db
        .selectFrom("promotion_code")
        .select(["affiliate_id", "code"])
        .where("affiliate_id", "is not", null)
        .orderBy("code")
        .execute(),
      db
        .selectFrom("commission_entry")
        .select(["affiliate_id", "currency_code"])
        .select(sql<number>`sum(amount)`.as("amount"))
        .where("status", "=", "APPROVED")
        .groupBy(["affiliate_id", "currency_code"])
        .execute(),
    ]);
    return affiliates.map((affiliate) => ({
      ...affiliate,
      codes: codes.flatMap((row) => (row.affiliate_id === affiliate.id ? [row.code] : [])),
      owed: owed.flatMap(({ affiliate_id, ...amount }) =>
        affiliate_id === affiliate.id ? [amount] : [],
      ),
    }));
  }

  /**
   * Write an affiliate.
   *
   * @param id The affiliate; null for a new one.
   * @param input What changes.
   * @returns Their id.
   */
  async save(id: string | null, input: Partial<AffiliateInput>): Promise<string> {
    const { changes, config } = this.deps;
    const { codes, ...values } = input;
    const contact_email = values.contact_email?.trim().toLowerCase();
    const row = { ...values, ...(contact_email && { contact_email }) };
    try {
      return await changes.run(async (db) => {
        const affiliateId = id ?? newId("aff");
        if (id) {
          const { numUpdatedRows } = await db
            .updateTable("affiliate")
            .set({ ...row, updated_at: new Date() })
            .where("id", "=", id)
            .executeTakeFirst();
          if (numUpdatedRows === 0n) throw notFound("Unknown affiliate");
        } else {
          await db
            .insertInto("affiliate")
            .values({
              ...(row as AffiliateInput),
              id: affiliateId,
              commission_rate: row.commission_rate ?? config.affiliates.defaultCommissionRate,
            })
            .execute();
        }
        if (codes) await this.#link(db, affiliateId, codes);
        return affiliateId;
      });
    } catch (error) {
      if (isDuplicate(error)) throw conflict("This handle or this email is already used");
      throw error;
    }
  }

  /** @param handle What the link of an affiliate ends with. @returns Who it is, and their code, for the page that welcomes the visitor. */
  async welcome(handle: string): Promise<{ id: string; name: string; code: string | null } | null> {
    if (!this.deps.config.flags.affiliates) return null;
    const affiliate = await this.deps.db
      .selectFrom("affiliate")
      .select(["id", "display_name as name"])
      .select((select) =>
        select
          .selectFrom("promotion_code as code")
          .innerJoin("promotion", "promotion.id", "code.promotion_id")
          .select("code.code")
          .whereRef("code.affiliate_id", "=", "affiliate.id")
          .where("promotion.status", "=", "ACTIVE")
          .orderBy("code.created_at")
          .limit(1)
          .as("code"),
      )
      .where("handle", "=", handle.toLowerCase())
      .where("status", "=", "ACTIVE")
      .executeTakeFirst();
    return affiliate ?? null;
  }

  /** @param id An affiliate who is signed in. @returns What their page shows. */
  async portal(id: string): Promise<AffiliateAccount> {
    const { db, links, payouts } = this.deps;
    const [affiliate, codes, totals, commissions, paid] = await Promise.all([
      db.selectFrom("affiliate").selectAll().where("id", "=", id).executeTakeFirst(),
      db.selectFrom("promotion_code").select("code").where("affiliate_id", "=", id).execute(),
      db
        .selectFrom("commission_entry")
        .select(["currency_code", "status"])
        .select(sql<number>`sum(amount)`.as("amount"))
        .where("affiliate_id", "=", id)
        .groupBy(["currency_code", "status"])
        .execute(),
      db
        .selectFrom("commission_entry")
        .select(["created_at", "amount", "currency_code", "status"])
        .where("affiliate_id", "=", id)
        .orderBy("created_at", "desc")
        .limit(MAX_COMMISSIONS)
        .execute(),
      db
        .selectFrom("affiliate_payout")
        .select(["created_at", "amount", "currency_code", "status", "paid_at"])
        .where("affiliate_id", "=", id)
        .orderBy("created_at", "desc")
        .limit(MAX_COMMISSIONS)
        .execute(),
    ]);
    if (!affiliate) throw notFound("Unknown affiliate");
    const chosen = payouts.methods.find(({ name }) => name === affiliate.payout_provider);
    return {
      name: affiliate.display_name,
      status: affiliate.status,
      commission_rate: affiliate.commission_rate,
      link: `${links.storeUrl}/r/${affiliate.handle}`,
      codes: codes.map(({ code }) => code),
      payout_method: {
        available: payouts.methods.map(({ name, title, asksEmail }) => ({
          ...{ name, title, asks_email: asksEmail },
        })),
        provider: chosen?.title ?? affiliate.payout_provider,
        ready: affiliate.payout_ready_at !== null,
        account: chosen?.asksEmail ? maskEmail(affiliate.payout_account) : null,
      },
      totals,
      commissions: commissions.map(({ created_at, ...entry }) => ({
        date: created_at.toISOString(),
        ...entry,
      })),
      payouts: paid.map(({ created_at, paid_at, ...payout }) => ({
        date: created_at.toISOString(),
        ...payout,
        paid_at: paid_at?.toISOString() ?? null,
      })),
    };
  }

  /** @param db The transaction. @param id An affiliate. @param codes The codes that credit them, and no other. */
  async #link(db: Db, id: string, codes: readonly string[]): Promise<void> {
    const wanted = [...new Set(codes.map((code) => code.trim().toUpperCase()))];
    const known = await db
      .selectFrom("promotion_code")
      .select(["code", "affiliate_id"])
      .where("code", "=", anyOf(wanted))
      .forUpdate()
      .execute();
    const unknown = wanted.filter((code) => !known.some((row) => row.code === code));
    if (unknown.length > 0) throw notFound(`Create these codes first: ${unknown.join(", ")}`);
    if (known.some(({ affiliate_id }) => affiliate_id && affiliate_id !== id)) {
      throw conflict("A code already belongs to another affiliate");
    }
    await db
      .updateTable("promotion_code")
      .set({ affiliate_id: null })
      .where("affiliate_id", "=", id)
      .execute();
    await db
      .updateTable("promotion_code")
      .set({ affiliate_id: id })
      .where("code", "=", anyOf(wanted))
      .execute();
  }
}

/** @param email An email. @returns It, with only its first letter and its domain. */
function maskEmail(email: string | null): string | null {
  return email && email.replace(/^(.).*(@.*)$/, "$1…$2");
}

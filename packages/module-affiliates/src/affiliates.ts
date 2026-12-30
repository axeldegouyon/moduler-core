import {
  type Audience,
  conflict,
  type CoreServices,
  isDuplicate,
  netTotalOf,
  newId,
  notFound,
  type OwnChanges,
  type OwnDb,
  type Placement,
  type Selectable,
  sql,
  stableUuid,
} from "@moduler/core/module";
import type { z } from "@moduler/sdk";
import type { AffiliateAccount } from "./account.ts";
import type { Commissions } from "./commissions.ts";
import affiliatesModule from "./index.ts";
import type { Payouts } from "./payouts.ts";
import type { settings } from "./settings.ts";
import type { AffiliateTable, AffiliateTables } from "./tables.ts";

type Db = OwnDb<AffiliateTables>;
export type AffiliateRecord = Selectable<AffiliateTable>;

/** What an operator says of an affiliate. */
export interface AffiliateInput {
  handle: string;
  display_name: string;
  contact_email: string;
  commission_rate?: number;
  status?: AffiliateRecord["status"];
  /** The codes that credit them. */
  codes?: string[];
}

/** What a cart keeps of the link that its visitor followed. */
export interface Attribution {
  /** The affiliate. */
  id: string;
}

/** The affiliates see their last commissions, not a whole life of them. */
const MAX_COMMISSIONS = 100;

interface Dependencies extends Pick<CoreServices, "links" | "events"> {
  db: Db;
  changes: OwnChanges<AffiliateTables>;
  payouts: Pick<Payouts, "methods">;
  commissions: Pick<Commissions, "credit" | "rateFor">;
  settings: z.output<typeof settings>;
}

/** The people who bring customers. */
export class Affiliates {
  private readonly deps: Dependencies;

  /** @param deps The database, the payouts and the settings. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /** @returns Every affiliate, with their codes and what the store owes them. */
  async list() {
    const { db } = this.deps;
    const [affiliates, codes, owed] = await Promise.all([
      db.selectFrom("affiliate").selectAll().orderBy("display_name").execute(),
      db.selectFrom("affiliate_code").select(["affiliate_id", "code"]).orderBy("code").execute(),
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
    const { changes, settings } = this.deps;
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
              commission_rate: row.commission_rate ?? settings.defaultCommissionRate,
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
    const affiliate = await this.deps.db
      .selectFrom("affiliate")
      .select(["id", "display_name as name"])
      .select((select) =>
        select
          .selectFrom("affiliate_code")
          .select("affiliate_code.code")
          .whereRef("affiliate_code.affiliate_id", "=", "affiliate.id")
          .orderBy("affiliate_code.created_at")
          .orderBy("affiliate_code.code")
          .limit(1)
          .as("code"),
      )
      .where("handle", "=", handle.toLowerCase())
      .where("status", "=", "ACTIVE")
      .executeTakeFirst();
    return affiliate ?? null;
  }

  /** @param sessionDays How long they stay signed in. @returns How they sign in. Only those that an operator added receive a link. */
  audience(sessionDays: number): Audience {
    return {
      ...{ name: "affiliate", template: "affiliate_sign_in", page: "affiliates/sign-in" },
      sessionDays,
      isKnown: async (email) => (await this.#member(this.deps.db, email)) !== null,
      enter: (transaction, email) =>
        this.deps.changes.run((db) => this.#member(db, email), transaction),
    };
  }

  /** @param db The database. @param email An address. @returns The affiliate that has it. */
  find(db: Db, email: string): Promise<AffiliateRecord | undefined> {
    return db
      .selectFrom("affiliate")
      .selectAll()
      .where("contact_email", "=", email)
      .executeTakeFirst();
  }

  /** @param db The database. @param email An address. @returns The id of the affiliate who may sign in with it. */
  async #member(db: Db, email: string): Promise<string | null> {
    const affiliate = await this.find(db, email);
    return affiliate && affiliate.status !== "CLOSED" ? affiliate.id : null;
  }

  /** @param db The database. @param code A code, in capitals. @returns The affiliate that it credits. */
  async ownerOf(db: Db, code: string): Promise<string | undefined> {
    const row = await db
      .selectFrom("affiliate_code")
      .select("affiliate_id")
      .where("code", "=", code)
      .executeTakeFirst();
    return row?.affiliate_id;
  }

  /**
   * Credit whoever brought an order: the owner of its code, or else of the link that its buyer
   * followed.
   *
   * @param db The transaction that places it.
   * @param placement The order and its cart.
   */
  async credit(db: Db, { cart, order, priced }: Placement): Promise<void> {
    const byCode = priced.code ? await this.ownerOf(db, priced.code) : undefined;
    const followed = cart.choices[affiliatesModule.name] as Attribution | undefined;
    const affiliate_id = byCode ?? followed?.id;
    if (!affiliate_id) return;
    const { commissions, events } = this.deps;
    const rate = await commissions.rateFor(db, affiliate_id, order.email);
    if (rate === null) return;
    const { id, currency_code, subject_id, customer_id } = order;
    const source = byCode ? "CODE" : "LINK";
    const base = netTotalOf(order);
    await commissions.credit(db, { id, currency_code, affiliate_id, source, base }, rate);
    await events.publish(
      {
        ...{ name: "affiliate.attributed", subjectId: subject_id, customerId: customer_id },
        eventId: stableUuid(`affiliate.attributed:${id}`),
        properties: { order_id: id, affiliate_id, source },
      },
      db,
    );
  }

  /** @param db The database. @param email An address. @returns The affiliate that has it, with what they earned. */
  async ofPerson(db: Db, email: string) {
    const affiliate = await this.find(db, email);
    if (!affiliate) return null;
    const theirs = <Table extends "commission_entry" | "affiliate_payout">(table: Table) =>
      db
        .selectFrom(table as "commission_entry")
        .selectAll()
        .where("affiliate_id", "=", affiliate.id)
        .execute();
    const commissions = await theirs("commission_entry");
    return { ...affiliate, commissions, payouts: await theirs("affiliate_payout") };
  }

  /** @param id An affiliate who is signed in. @returns What their page shows. */
  async portal(id: string): Promise<AffiliateAccount> {
    const { db, links, payouts } = this.deps;
    const [affiliate, codes, totals, commissions, paid] = await Promise.all([
      db.selectFrom("affiliate").selectAll().where("id", "=", id).executeTakeFirst(),
      db.selectFrom("affiliate_code").select("code").where("affiliate_id", "=", id).execute(),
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

  /** @param db The transaction. @param affiliate_id An affiliate. @param codes The codes that credit them, and no other. */
  async #link(db: Db, affiliate_id: string, codes: readonly string[]): Promise<void> {
    const wanted = [...new Set(codes.map((code) => code.trim().toUpperCase()))];
    await db
      .deleteFrom("affiliate_code")
      .where("affiliate_id", "=", affiliate_id)
      .$if(wanted.length > 0, (query) => query.where("code", "not in", wanted))
      .execute();
    if (wanted.length === 0) return;
    await db
      .insertInto("affiliate_code")
      .values(wanted.map((code) => ({ code, affiliate_id })))
      .onConflict((conflict) => conflict.column("code").doNothing())
      .execute();
    const { count } = await db
      .selectFrom("affiliate_code")
      .select((select) => select.fn.countAll<number>().as("count"))
      .where("affiliate_id", "=", affiliate_id)
      .executeTakeFirstOrThrow();
    if (Number(count) < wanted.length) {
      throw conflict("A code already belongs to another affiliate");
    }
  }
}

/** @param email An email. @returns It, with only its first letter and its domain. */
function maskEmail(email: string | null): string | null {
  return email && email.replace(/^(.).*(@.*)$/, "$1…$2");
}

import {
  anyOf,
  lockKey,
  newId,
  notAllowed,
  type OwnChanges,
  type OwnDb,
  type Selectable,
  sql,
} from "@moduler/core/module";
import { roundMoney } from "@moduler/sdk";
import type { AffiliateTables, CommissionEntryTable } from "./tables.ts";

type Db = OwnDb<AffiliateTables>;

export type CommissionRecord = Selectable<CommissionEntryTable>;

/** Held by whoever prepares a payout or blocks a commission: neither happens during the other. */
export const PAYOUTS_LOCK = "affiliate-payouts";

/** An order that an affiliate brought. */
export interface CreditedOrder {
  id: string;
  currency_code: string;
  affiliate_id: string;
  source: "CODE" | "LINK";
  /** What the lines cost, without the VAT and after the discounts. */
  base: number;
}

/** What the affiliates earn, and what is taken back when an order is refunded. */
export class Commissions {
  private readonly deps: { db: Db; changes: OwnChanges<AffiliateTables> };

  /** @param deps The database. */
  constructor(deps: { db: Db; changes: OwnChanges<AffiliateTables> }) {
    this.deps = deps;
  }

  /**
   * Find whether an affiliate may be credited for an order.
   *
   * @param db The transaction.
   * @param affiliateId The affiliate.
   * @param email Who buys. Nobody earns a commission on their own order.
   * @returns Their commission rate; null when they may not.
   */
  async rateFor(db: Db, affiliateId: string, email: string): Promise<number | null> {
    const affiliate = await db
      .selectFrom("affiliate")
      .select("commission_rate")
      .where("id", "=", affiliateId)
      .where("status", "=", "ACTIVE")
      .where("contact_email", "!=", email.trim().toLowerCase())
      .executeTakeFirst();
    return affiliate?.commission_rate ?? null;
  }

  /** @param db The transaction that places the order. @param order The order. @param rate The rate of the affiliate. */
  async credit(db: Db, order: CreditedOrder, rate: number): Promise<void> {
    await db
      .insertInto("commission_entry")
      .values({
        ...{ id: newId("comm"), order_id: order.id, affiliate_id: order.affiliate_id },
        source: order.source,
        ...{ base_amount: order.base, rate, currency_code: order.currency_code },
        amount: roundMoney(order.base * rate, order.currency_code),
      })
      .execute();
  }

  /** @param db The transaction. @param orderId An order that was delivered. @param after When its customer cannot withdraw any more. */
  async schedule(db: Db, orderId: string, after: Date): Promise<void> {
    await db
      .updateTable("commission_entry")
      .set({ approve_after: after, updated_at: new Date() })
      .where("order_id", "=", orderId)
      .where("cause", "is", null)
      .where("status", "=", "PENDING")
      .where("approve_after", "is", null)
      .execute();
  }

  /** Approve the commissions of the orders that cannot come back any more. */
  async approveDue(): Promise<void> {
    await this.deps.db
      .updateTable("commission_entry")
      .set({ status: "APPROVED", updated_at: new Date() })
      .where("status", "=", "PENDING")
      .where("approve_after", "<=", new Date())
      .where("is_held", "=", false)
      .execute();
  }

  /** @param db The transaction. @param orderId An order. @param isHeld Whether its commission waits for the end of a dispute. */
  async hold(db: Db, orderId: string, isHeld: boolean): Promise<void> {
    await lockKey(db, PAYOUTS_LOCK);
    await db
      .updateTable("commission_entry")
      .set({ is_held: isHeld, updated_at: new Date() })
      .where("order_id", "=", orderId)
      .where("cause", "is", null)
      .where("payout_id", "is", null)
      .where("is_held", "!=", isHeld)
      .execute();
  }

  /**
   * Take back the commission of what the customer does not pay any more. A commission that was not
   * paid is lowered; else a negative one is taken from the next payout.
   *
   * @param db The transaction, which holds the order.
   * @param loss What the order has lost: the cause, what it takes off the base and what is left.
   */
  async reverse(
    db: Db,
    loss: { orderId: string; cause: string; lost: number; remaining: number },
  ): Promise<void> {
    const entries = await db
      .selectFrom("commission_entry")
      .selectAll()
      .where("order_id", "=", loss.orderId)
      .forUpdate()
      .execute();
    const original = entries.find(({ cause }) => cause === null);
    if (!original || original.status === "VOIDED") return;
    const { currency_code: currency, rate } = original;
    const reversed = -entries
      .filter(({ cause }) => cause !== null)
      .reduce((sum, entry) => sum + entry.base_amount, 0);
    const remaining = Math.max(loss.remaining, 0);
    if (original.status !== "PAID" && !original.payout_id) {
      // A payout that failed leaves the negative entries made while it was on its way.
      const base = roundMoney(Math.min(original.base_amount, remaining + reversed), currency);
      await db
        .updateTable("commission_entry")
        .set({
          ...{ base_amount: base, amount: roundMoney(base * rate, currency) },
          ...(base === 0 && { status: "VOIDED" }),
          updated_at: new Date(),
        })
        .where("id", "=", original.id)
        .execute();
      return;
    }
    if (entries.some(({ cause }) => cause === loss.cause)) return;
    const base = roundMoney(
      Math.min(loss.lost, original.base_amount - reversed - remaining),
      currency,
    );
    if (base <= 0) return;
    await db
      .insertInto("commission_entry")
      .values({
        ...{ id: newId("comm"), order_id: loss.orderId, cause: loss.cause, status: "APPROVED" },
        ...{ affiliate_id: original.affiliate_id, source: original.source },
        ...{ rate, currency_code: currency },
        ...{ base_amount: -base, amount: -roundMoney(base * rate, currency) },
      })
      .execute();
  }

  /**
   * Write down commissions that an operator paid by hand.
   *
   * @param entryIds The commissions.
   * @param reference What the bank calls the transfer.
   * @param operatorId Who paid.
   * @returns The payout.
   * @throws {StoreError} If they cannot be paid together.
   */
  async payByHand(entryIds: string[], reference: string, operatorId: string) {
    return this.deps.changes.run(async (db) => {
      await lockKey(db, PAYOUTS_LOCK);
      const entries = await db
        .selectFrom("commission_entry")
        .selectAll()
        .where("id", "=", anyOf(entryIds))
        .execute();
      const [first] = entries;
      const isPayable =
        first &&
        entries.length === new Set(entryIds).size &&
        entries.every(
          (entry) =>
            entry.status === "APPROVED" &&
            !entry.payout_id &&
            !entry.is_held &&
            entry.affiliate_id === first.affiliate_id &&
            entry.currency_code === first.currency_code,
        );
      const amount = isPayable ? totalOf(entries) : 0;
      if (!isPayable || amount <= 0) {
        throw notAllowed(
          "Choose approved, unpaid commissions of one affiliate, in one currency, with a positive total",
        );
      }
      const id = newId("payout");
      const now = new Date();
      const payout = await db
        .insertInto("affiliate_payout")
        .values({
          ...{ id, affiliate_id: first.affiliate_id, provider: "MANUAL", amount, status: "PAID" },
          ...{ currency_code: first.currency_code, idempotency_key: id, provider_ref: reference },
          ...{ approved_by: operatorId, approved_at: now, paid_at: now },
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await db
        .updateTable("commission_entry")
        .set({ payout_id: id, status: "PAID", updated_at: now })
        .where("id", "=", anyOf(entryIds))
        .execute();
      return payout;
    });
  }

  /**
   * List the commissions, for the accounts.
   *
   * @param filter Their status and the days when they were earned.
   * @returns One row per commission, the oldest first.
   */
  async list({
    status,
    from,
    to,
  }: {
    status?: CommissionRecord["status"];
    from?: Date;
    to?: Date;
  }) {
    const rows = await this.deps.db
      .selectFrom("commission_entry as entry")
      .innerJoin("affiliate", "affiliate.id", "entry.affiliate_id")
      .leftJoin("order", "order.id", "entry.order_id")
      .leftJoin("affiliate_payout as payout", "payout.id", "entry.payout_id")
      .select(["entry.id", "entry.affiliate_id", "affiliate.display_name as affiliate"])
      .select(["entry.order_id", "order.number as order_number"])
      .select(sql<string>`case when entry.cause is null then 'order' else 'refund' end`.as("kind"))
      .select(["entry.base_amount", "entry.rate", "entry.amount", "entry.currency_code"])
      .select(["entry.status", "entry.is_held", "entry.created_at", "payout.paid_at"])
      .select("payout.provider_ref as reference")
      .$if(status !== undefined, (query) => query.where("entry.status", "=", status!))
      .$if(from !== undefined, (query) => query.where("entry.created_at", ">=", from!))
      .$if(to !== undefined, (query) => query.where("entry.created_at", "<", to!))
      .orderBy("entry.created_at")
      .execute();
    return rows.map((row) => ({
      ...row,
      created_at: row.created_at.toISOString(),
      paid_at: row.paid_at?.toISOString() ?? null,
    }));
  }
}

/** @param entries Commissions in one currency. @returns Their sum. */
export function totalOf(
  entries: readonly Pick<CommissionRecord, "amount" | "currency_code">[],
): number {
  const [first] = entries;
  return first
    ? roundMoney(
        entries.reduce((sum, { amount }) => sum + amount, 0),
        first.currency_code,
      )
    : 0;
}

import { PaymentRefusedError, roundMoney, type StoreConfig } from "@moduler/config";
import type { Selectable } from "kysely";
import { sql } from "kysely";
import type { Alerts } from "../alerts/index.js";
import type { Changes } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import { notAllowed } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { moneyText } from "../platform/money.js";
import { defineJob, type Queue } from "../platform/queue.js";
import type { PaymentAdapters } from "./adapters.js";
import { knownOf } from "./payments.js";
import type { RefundTable } from "./tables.js";

/** Tries for about a day, then the operators do it by hand at the provider. */
export const sendRefund = defineJob<{ id: string }>("send-refund", { tries: 30 });

export type RefundRecord = Selectable<RefundTable>;

/** Money to give back. */
export interface RefundWish {
  orderId: string;
  amount: number;
  /** The same key makes a repeat count once. */
  key: string;
  note?: string | null;
  returnId?: string | null;
  createdBy?: string | null;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send">;
  adapters: PaymentAdapters;
  alerts: Pick<Alerts, "raise">;
  /** What follows money that was given back, in the same transaction. */
  onDone: (db: Db, refund: RefundRecord) => Promise<void>;
  config: Pick<StoreConfig, "defaultLocale">;
}

/**
 * The money that goes back to the customers. It is decided in a transaction, then sent by a job
 * with a key: the provider pays once, however many times it is asked.
 */
export class Refunds {
  /** @param deps The database, the providers and what follows. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Decide to give money back, from the payments of an order.
   *
   * @param db The transaction.
   * @param wish How much, for which order.
   * @returns The refunds, one per payment that is needed.
   * @throws {StoreError} If the customer did not pay as much.
   */
  async ask(db: Db, wish: RefundWish): Promise<void> {
    const { orderId, key } = wish;
    const payments = await db
      .selectFrom("payment")
      .selectAll()
      .where("order_id", "=", orderId)
      .where("status", "=", "PAID")
      .orderBy("created_at")
      .forUpdate()
      .execute();
    const known = await db
      .selectFrom("refund")
      .select("id")
      .where("idempotency_key", "like", `${key}:%`)
      .executeTakeFirst();
    if (known) return;
    let due = wish.amount;
    for (const payment of payments) {
      const currency = payment.currency_code;
      const amount = Math.min(due, roundMoney(payment.amount - payment.refunded, currency));
      if (amount <= 0) continue;
      due = roundMoney(due - amount, currency);
      const id = newId("ref");
      await db
        .insertInto("refund")
        .values({
          ...{ id, order_id: orderId, payment_id: payment.id, amount, currency_code: currency },
          return_id: wish.returnId ?? null,
          note: wish.note ?? null,
          idempotency_key: `${key}:${payment.id}`,
          created_by: wish.createdBy ?? null,
        })
        .execute();
      await db
        .updateTable("payment")
        .set({ refunded: sql`refunded + ${amount}`, updated_at: new Date() })
        .where("id", "=", payment.id)
        .execute();
      await this.deps.queue.send(db, sendRefund, { id });
    }
    if (due > 0) throw notAllowed("This is more than the customer paid");
  }

  /** @param id A refund. The provider gives the money back. */
  async send(id: string): Promise<void> {
    const { changes, adapters, onDone } = this.deps;
    const refund = await this.#read(id);
    if (refund?.status !== "PENDING") return;
    const payment = await this.deps.db
      .selectFrom("payment")
      .selectAll()
      .where("id", "=", refund.payment_id)
      .executeTakeFirstOrThrow();
    try {
      await adapters.get(payment.provider).refund(knownOf(payment), refund.amount, id);
    } catch (error) {
      if (!(error instanceof PaymentRefusedError)) throw error;
      await this.giveUp(id, error);
      return;
    }
    await changes.run(async (db) => {
      const { numUpdatedRows } = await db
        .updateTable("refund")
        .set({ status: "DONE", done_at: new Date() })
        .where("id", "=", id)
        .where("status", "=", "PENDING")
        .executeTakeFirst();
      if (numUpdatedRows === 1n) await onDone(db, refund);
    });
  }

  /** @param id A refund that the provider refuses. The operators hear of it. @param error Why. */
  async giveUp(id: string, error: Error): Promise<void> {
    const { changes, alerts } = this.deps;
    await changes.run(async (db) => {
      const refund = await db
        .updateTable("refund")
        .set({ status: "FAILED" })
        .where("id", "=", id)
        .where("status", "=", "PENDING")
        .returningAll()
        .executeTakeFirst();
      if (!refund) return;
      const { payment_id, amount } = refund;
      await db
        .updateTable("payment")
        .set({ refunded: sql`refunded - ${amount}`, updated_at: new Date() })
        .where("id", "=", payment_id)
        .execute();
      await alerts.raise("refundFailed", await this.#describe(db, refund, error.message), db);
    });
  }

  /**
   * Tell the operators that the bank sent the money of a refund back. The refund stays, with its
   * credit note: the store still owes the money, and pays it in another way.
   *
   * @param orderId The order. @param amount How much. @param currency Its currency.
   */
  async returned(orderId: string, amount: number, currency_code: string, db: Db): Promise<void> {
    const about = { order_id: orderId, amount, currency_code };
    const values = await this.#describe(db, about, "RETURNED_BY_THE_BANK");
    await this.deps.alerts.raise("refundFailed", values, db);
  }

  /** @param id A refund. @returns It. */
  #read(id: string): Promise<RefundRecord | undefined> {
    return this.deps.db.selectFrom("refund").selectAll().where("id", "=", id).executeTakeFirst();
  }

  /** @param db The database. @param refund A refund. @param reason Why it failed. @returns The words of the alert. */
  async #describe(
    db: Db,
    {
      order_id,
      amount,
      currency_code,
    }: Pick<RefundRecord, "order_id" | "amount" | "currency_code">,
    reason: string,
  ) {
    const order = await db
      .selectFrom("order")
      .select("number")
      .where("id", "=", order_id)
      .executeTakeFirst();
    const { defaultLocale } = this.deps.config;
    return {
      number: order?.number ?? "–",
      amount: moneyText(amount, currency_code, defaultLocale),
      reason,
    };
  }
}

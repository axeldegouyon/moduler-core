import { roundMoney } from "@moduler/config";
import type { Alerts } from "../alerts/index.js";
import type { Invoices } from "../invoices/index.js";
import type { PaymentRecord, Payments, Refunds } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import { notAllowed } from "../platform/errors.js";
import { defineJob, type Queue } from "../platform/queue.js";
import type { SupplierOrders } from "../supply/index.js";
import type { OrderRecord, Orders } from "./orders.js";
import { handOff } from "./progress.js";

/** Takes the money of an order, then sends it to its supplier. For a cancelled one, gives it back. */
export const settleOrder = defineJob<{ id: string }>("settle-order", { tries: 5 });
/** Writes the invoice of an order, and its credit notes. */
export const issueInvoices = defineJob<{ id: string }>("issue-invoices");

const HOUR_MS = 3_600_000;
/** An order that is placed is settled by its own job. The task only looks after the others. */
const GRACE_MS = 5 * 60_000;

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send" | "sendAll">;
  orders: Pick<Orders, "lock">;
  payments: Payments;
  refunds: Pick<Refunds, "ask">;
  supplierOrders: Pick<SupplierOrders, "lock" | "complete">;
  invoices: Pick<Invoices, "settle">;
  alerts: Pick<Alerts, "raise">;
}

/** The money of the orders: taken before they leave, given back when they are cancelled. */
export class Settlement {
  /** @param deps The payments, the suppliers and the invoices. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Take the money of an order, then let it go to its supplier. Done again, it changes nothing.
   *
   * @param id The order.
   * @throws {Error} If the money cannot be taken, so that the job tries again.
   */
  async settle(id: string): Promise<void> {
    const { db, changes, queue, payments, orders, supplierOrders, alerts } = this.deps;
    const order = await db.selectFrom("order").selectAll().where("id", "=", id).executeTakeFirst();
    if (!order) return;
    const known = await payments.ofOrder(id);
    if (order.status === "CANCELLED") return this.#undo(order, known);
    const now: PaymentRecord[] = [];
    for (const payment of known) {
      const isOpen = payment.status === "WAITING" || payment.status === "PENDING";
      const read = isOpen ? (await payments.refresh(payment.id)).payment : payment;
      now.push(await payments.capture(read));
    }
    // The bank takes days to accept some payments: the store asks again, and waits.
    if (now.some(({ status }) => status === "PENDING")) return;
    if (sum(now, "amount", order.currency_code) < order.total) {
      throw notAllowed(`The order ${order.number} is not paid: ${now[0]?.refusal ?? "no payment"}`);
    }
    await changes.run(async (transaction) => {
      const locked = await orders.lock(transaction, id);
      if (locked.status === "CANCELLED") return queue.send(transaction, settleOrder, { id });
      await queue.send(transaction, issueInvoices, { id });
      const waiting = await supplierOrders.lock(transaction, { orderId: id });
      const isRouted =
        waiting?.handoff_status !== "UNROUTED" ||
        (await supplierOrders.complete(transaction, waiting));
      if (!isRouted) {
        return alerts.raise("orderNotRouted", { number: order.number }, transaction);
      }
      const isToSend = waiting && ["UNROUTED", "PENDING"].includes(waiting.handoff_status);
      if (isToSend) await queue.send(transaction, handOff, { id: waiting.id });
    });
  }

  /** @param id An order whose money could not be taken. It is tried again in an hour. */
  async giveUp(id: string): Promise<void> {
    const { db, queue, alerts } = this.deps;
    const order = await db
      .selectFrom("order")
      .select("number")
      .where("id", "=", id)
      .executeTakeFirst();
    if (!order) return;
    await alerts.raise("paymentFailed", { number: order.number });
    await queue.send(db, settleOrder, { id }, new Date(Date.now() + HOUR_MS));
  }

  /** Look after the orders whose payment the bank still examines, or that no supplier can ship yet. */
  async followAll(): Promise<void> {
    const { db, queue } = this.deps;
    const before = new Date(Date.now() - GRACE_MS);
    const [unpaid, unrouted] = await Promise.all([
      db
        .selectFrom("payment")
        .select("order_id as id")
        .distinct()
        .where("order_id", "is not", null)
        .where("status", "in", ["PENDING", "HELD"])
        .where("created_at", "<", before)
        .$narrowType<{ id: string }>()
        .execute(),
      db
        .selectFrom("supplier_order")
        .innerJoin("order", "order.id", "supplier_order.order_id")
        .select("order.id")
        .where("supplier_order.handoff_status", "=", "UNROUTED")
        .where("order.status", "=", "OPEN")
        .where("supplier_order.created_at", "<", before)
        .execute(),
    ]);
    const ids = new Set([...unpaid, ...unrouted].map(({ id }) => id));
    await queue.sendAll(
      db,
      settleOrder,
      [...ids].map((id) => ({ id })),
    );
  }

  /** @param id An order. Writes the documents that it lacks. */
  async invoice(id: string): Promise<void> {
    await this.deps.invoices.settle(id);
  }

  /** @param id An order whose documents could not be written. They are tried again the next day. */
  async invoiceNotIssued(id: string): Promise<void> {
    const { db, queue, alerts } = this.deps;
    const order = await db
      .selectFrom("order")
      .select("number")
      .where("id", "=", id)
      .executeTakeFirst();
    if (!order) return;
    await alerts.raise("invoiceNotIssued", { number: order.number });
    await queue.send(db, issueInvoices, { id }, new Date(Date.now() + 24 * HOUR_MS));
  }

  /** @param order An order that was cancelled. @param known Its payments. */
  async #undo(order: OrderRecord, known: readonly PaymentRecord[]): Promise<void> {
    const { db, changes, payments, refunds, queue } = this.deps;
    const now: PaymentRecord[] = [];
    for (const payment of known) now.push(await payments.cancel(payment));
    const { id, currency_code: currency, cancelled_by: createdBy } = order;
    const left = sum(now, "amount", currency) - sum(now, "refunded", currency);
    const amount = roundMoney(left, currency);
    if (amount > 0) {
      await changes.run((transaction) =>
        refunds.ask(transaction, { orderId: id, amount, key: `cancel:${id}`, createdBy }),
      );
    }
    await queue.send(db, issueInvoices, { id });
  }
}

/** @param payments Some payments. @param field What to add up. @param currency Their currency. @returns The sum, for those that are paid. */
function sum(
  payments: readonly PaymentRecord[],
  field: "amount" | "refunded",
  currency: string,
): number {
  return roundMoney(
    payments.reduce((all, one) => all + (one.status === "PAID" ? one[field] : 0), 0),
    currency,
  );
}

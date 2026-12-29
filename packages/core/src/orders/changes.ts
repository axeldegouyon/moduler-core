import { roundMoney, SupplierError } from "@moduler/config";
import { sql } from "kysely";
import type { Commissions } from "../affiliates/index.js";
import type { Alerts } from "../alerts/index.js";
import type { Events } from "../events/index.js";
import type { RefundRecord, Refunds } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import { conflict, invalid, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { defineJob, type Queue } from "../platform/queue.js";
import { stableUuid } from "../platform/subject.js";
import type { Promotions } from "../promotions/index.js";
import type { Stock } from "../stock/index.js";
import { hasLeft, type SupplierOrders } from "../supply/index.js";
import { netTotalOf, type OrderLineRecord, type Orders, stockOf } from "./orders.js";
import type { OrderProgress } from "./progress.js";
import { issueInvoices, settleOrder } from "./settlement.js";

/** Opens a return at the supplier, which says where the customer sends the parcel. */
export const openReturn = defineJob<{ id: string }>("open-return", { tries: 5 });

const OPEN_AGAIN_MS = 2 * 60_000;

/** Some units of a line. */
export interface LineQuantity {
  id: string;
  quantity: number;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send">;
  orders: Orders;
  supplierOrders: SupplierOrders;
  progress: Pick<OrderProgress, "announce">;
  refunds: Pick<Refunds, "ask">;
  promotions: Pick<Promotions, "giveBack">;
  stock: Pick<Stock, "release" | "restock">;
  commissions: Pick<Commissions, "reverse">;
  events: Pick<Events, "publish">;
  alerts: Pick<Alerts, "raise">;
}

/** What changes an order after it was placed: a cancellation, a return, a refund. */
export class OrderChanges {
  /** @param deps The orders and what follows a change. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Cancel an order whose parcel has not left. Its money goes back in a moment.
   *
   * @param id The order.
   * @param by The operator; null when the customer withdrew.
   * @throws {StoreError} If the parcel has left, or if the supplier refuses.
   */
  async cancel(id: string, by: string | null = null): Promise<void> {
    const { db, changes, queue, orders, supplierOrders, progress, alerts } = this.deps;
    const known = await orders.read(id);
    if (known.status === "CANCELLED") return;
    const before = await db
      .selectFrom("supplier_order")
      .selectAll()
      .where("order_id", "=", id)
      .executeTakeFirst();
    if (hasLeft(before?.stage ?? null)) {
      throw notAllowed("A shipped order cannot be cancelled; open a return instead");
    }
    const ref = before?.stage === "CANCELLED" ? null : (before?.supplier_ref ?? null);
    const isTold = ref === null || (await this.#cancelAtSupplier(before!));
    await changes.run(async (transaction) => {
      if ((await orders.lock(transaction, id)).status === "CANCELLED") return;
      const order = await orders.read(id, transaction);
      const supplierOrder = await supplierOrders.lock(transaction, { orderId: id });
      if (supplierOrder) {
        if (supplierOrder.supplier_ref !== (before?.supplier_ref ?? null)) {
          throw conflict("The order was sent to the supplier meanwhile: try again");
        }
        const author = by
          ? { source: "operator" as const, operatorId: by }
          : { source: "store" as const };
        const outcome = await supplierOrders.cancel(transaction, supplierOrder, author);
        await progress.announce(transaction, order, outcome);
      }
      const all = order.lines.map((line) => ({ id: line.id, quantity: line.current_quantity }));
      const about = { kind: "CANCELLATION" as const, status: "CONFIRMED" as const, by };
      await this.#record(transaction, id, { ...about, lines: all, difference: -order.total });
      await this.deps.stock.release(transaction, stockOf(order));
      await this.deps.promotions.giveBack(transaction, id);
      await this.deps.commissions.reverse(transaction, {
        ...{ orderId: id, cause: `cancel:${id}` },
        ...{ lost: netTotalOf(order), remaining: 0 },
      });
      await orders.cancel(transaction, id, by);
      if (!isTold) {
        const about = { number: order.number, reference: ref! };
        await alerts.raise("cancelAtSupplier", about, transaction);
      }
      await queue.send(transaction, settleOrder, { id });
    });
  }

  /**
   * Open a return.
   *
   * @param orderId The order.
   * @param items What comes back.
   * @param about Who opens it, and the statement of the customer who withdraws.
   * @returns The return.
   * @throws {StoreError} If the order was not shipped, or if more comes back than was bought.
   */
  async requestReturn(
    orderId: string,
    items: readonly LineQuantity[],
    { by = null, statementId = null }: { by?: string | null; statementId?: string | null } = {},
  ): Promise<string> {
    const { changes, orders, supplierOrders, queue } = this.deps;
    const opened = await changes.run(async (db) => {
      const { status } = await orders.lock(db, orderId);
      const { lines } = await orders.read(orderId, db);
      const supplierOrder = await supplierOrders.lock(db, { orderId });
      if (status === "CANCELLED" || !hasLeft(supplierOrder?.stage ?? null)) {
        throw notAllowed("Only an order that was shipped can come back");
      }
      const open = await db
        .selectFrom("return_line as line")
        .innerJoin("return", "return.id", "line.return_id")
        .select(["line.order_line_id", "line.quantity"])
        .where("return.order_id", "=", orderId)
        .where("return.status", "=", "REQUESTED")
        .execute();
      const wanted = merge(items);
      if (wanted.length === 0) throw invalid("Choose what comes back");
      for (const { id, quantity } of wanted) {
        const line = lines.find((one) => one.id === id);
        if (!line) throw notFound("Unknown order item");
        const coming = open.reduce(
          (all, one) => all + (one.order_line_id === id ? one.quantity : 0),
          0,
        );
        if (quantity > line.current_quantity - coming) {
          throw notAllowed("More items come back than were bought");
        }
      }
      const about = { kind: "RETURN" as const, status: "REQUESTED" as const, by, difference: 0 };
      const order_change_id = await this.#record(db, orderId, { ...about, lines: wanted });
      const id = newId("ret");
      await db
        .insertInto("return")
        .values({
          ...{ id, order_id: orderId, order_change_id },
          withdrawal_statement_id: statementId,
        })
        .execute();
      await db
        .insertInto("return_line")
        .values(
          wanted.map((line) => ({
            ...{ return_id: id, order_line_id: line.id, quantity: line.quantity },
          })),
        )
        .execute();
      await queue.send(db, openReturn, { id }, new Date(Date.now() + OPEN_AGAIN_MS));
      return id;
    });
    // At once, so that the customer reads where to send the parcel. The job repeats what failed.
    await this.openAtSupplier(opened).catch(() => undefined);
    return opened;
  }

  /**
   * Open a return at the supplier. An operator does it when the supplier cannot.
   *
   * @param id The return.
   */
  async openAtSupplier(id: string): Promise<void> {
    const { db, supplierOrders, alerts } = this.deps;
    const opened = await db
      .selectFrom("return")
      .innerJoin("order", "order.id", "return.order_id")
      .innerJoin("supplier_order", "supplier_order.order_id", "order.id")
      .selectAll("supplier_order")
      .select(["order.number", "return.instructions"])
      .where("return.id", "=", id)
      .where("return.status", "=", "REQUESTED")
      .executeTakeFirst();
    if (!opened || opened.instructions !== null) return;
    if (opened.supplier_ref) {
      const lines = await db
        .selectFrom("return_line as line")
        .innerJoin("order_line as bought", "bought.id", "line.order_line_id")
        .innerJoin("supplier_order_line as sent", "sent.order_line_id", "bought.id")
        .select(["sent.supplier_sku as supplierSku", "sent.quantity as sent"])
        .select(["bought.quantity as bought", "line.quantity as returned"])
        .where("line.return_id", "=", id)
        .execute();
      const gateway = await supplierOrders.gatewayOf(opened);
      if (gateway.capabilities().returns) {
        const { instructions = "" } = await gateway.createReturn(
          opened.supplier_ref,
          // A bundle has one line per part at the supplier, for all the bundles of the order.
          lines.map(({ supplierSku, sent, bought, returned }) => ({
            supplierSku,
            quantity: (sent / bought) * returned,
          })),
        );
        await db.updateTable("return").set({ instructions }).where("id", "=", id).execute();
        return;
      }
    }
    const isOwn = opened.handoff_status === "BY_HAND";
    await alerts.raise(isOwn ? "returnToStore" : "returnAtSupplier", { number: opened.number });
    // Told once: the operator goes on from there.
    await db.updateTable("return").set({ instructions: "" }).where("id", "=", id).execute();
  }

  /** @param id A return that the supplier did not open. An operator does. */
  async returnNotOpened(id: string): Promise<void> {
    const { db, alerts } = this.deps;
    const order = await db
      .selectFrom("return")
      .innerJoin("order", "order.id", "return.order_id")
      .select("order.number")
      .where("return.id", "=", id)
      .executeTakeFirst();
    if (order) await alerts.raise("returnAtSupplier", { number: order.number });
  }

  /**
   * Write down that a return has arrived, and give the money back.
   *
   * @param orderId The order.
   * @param id The return.
   * @param items What was received; everything that was announced by default.
   * @param about Who says so, and whether the goods can be sold again.
   */
  async receiveReturn(
    orderId: string,
    id: string,
    items: readonly LineQuantity[] | null,
    { by, isSellable }: { by: string; isSellable: boolean },
  ): Promise<void> {
    const { changes, orders, refunds, stock } = this.deps;
    await changes.run(async (db) => {
      await orders.lock(db, orderId);
      const opened = await this.#openReturn(db, orderId, id);
      const expected = await db
        .selectFrom("return_line")
        .select(["order_line_id as id", "quantity"])
        .where("return_id", "=", id)
        .execute();
      const received = merge(items ?? expected);
      for (const { id: lineId, quantity } of received) {
        if (quantity > (expected.find((one) => one.id === lineId)?.quantity ?? 0)) {
          throw invalid("More items were received than announced");
        }
        await db
          .updateTable("return_line")
          .set({ received_quantity: quantity })
          .where("return_id", "=", id)
          .where("order_line_id", "=", lineId)
          .execute();
      }
      const order = await orders.read(orderId, db);
      const units = new Map(received.map((one) => [one.id, one.quantity]));
      const amount = await this.#dueFor(db, order, units);
      const now = new Date();
      await db
        .updateTable("return")
        .set({ status: "RECEIVED", received_at: now })
        .where("id", "=", id)
        .execute();
      await db
        .updateTable("order_change")
        .set({ status: "CONFIRMED", confirmed_at: now, difference: -amount })
        .where("id", "=", opened.order_change_id)
        .execute();
      await orders.take(db, orderId, units);
      if (isSellable) {
        const back = order.lines.map((line) => ({
          ...line,
          current_quantity: units.get(line.id) ?? 0,
        }));
        await stock.restock(db, stockOf({ lines: back }));
      }
      if (amount <= 0) return;
      const note = "Return received";
      const wish = { orderId, amount, key: `return:${id}`, note, returnId: id, createdBy: by };
      await refunds.ask(db, wish);
    });
  }

  /** @param orderId The order. @param id A return that does not come. */
  async cancelReturn(orderId: string, id: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      await this.deps.orders.lock(db, orderId);
      const { order_change_id } = await this.#openReturn(db, orderId, id);
      await db.updateTable("return").set({ status: "CANCELLED" }).where("id", "=", id).execute();
      await db
        .updateTable("order_change")
        .set({ status: "CANCELLED" })
        .where("id", "=", order_change_id)
        .execute();
    });
  }

  /**
   * Give money back without a return, such as a gesture.
   *
   * @param orderId The order.
   * @param refund How much, why, who decides, and a key that makes a second click harmless.
   */
  async refund(
    orderId: string,
    refund: { amount: number; note: string | null; key: string; by: string },
  ): Promise<void> {
    const { changes, orders, refunds } = this.deps;
    await changes.run(async (db) => {
      const { currency_code } = await orders.lock(db, orderId);
      const { amount, note, by: createdBy } = refund;
      if (roundMoney(amount, currency_code) !== amount) throw invalid("Too many decimals");
      const key = `manual:${orderId}:${refund.key}`;
      await refunds.ask(db, { orderId, amount, note, key, createdBy });
    });
  }

  /**
   * Do what follows money that went back.
   *
   * @param db The transaction that writes the refund down.
   * @param refund The refund.
   */
  async onRefunded(db: Db, refund: RefundRecord): Promise<void> {
    const { orders, events, queue } = this.deps;
    const order = await orders.read(refund.order_id, db);
    await this.takeBack(db, order.id, refund.id, refund.amount);
    await events.publish(
      {
        name: "order.refunded",
        eventId: stableUuid(`order.refunded:${refund.id}`),
        ...{ subjectId: order.subject_id, customerId: order.customer_id },
        properties: {
          ...{ order_id: order.id, order_number: order.number, refund_id: refund.id },
          ...{ value: refund.amount, currency: refund.currency_code },
        },
      },
      db,
    );
    await queue.send(db, issueInvoices, { id: order.id });
  }

  /**
   * Lower the commission of an order by the share of the money that it lost.
   *
   * @param db The transaction.
   * @param orderId The order.
   * @param cause The refund, or the dispute that was lost.
   * @param amount What it took.
   */
  async takeBack(db: Db, orderId: string, cause: string, amount: number): Promise<void> {
    const order = await this.deps.orders.read(orderId, db);
    const { rows } = await returnedTo(db, orderId);
    const paid = rows[0]?.paid ?? 0;
    if (paid <= 0) return;
    const base = netTotalOf(order);
    const share = (part: number) => roundMoney(base * part, order.currency_code);
    await this.deps.commissions.reverse(db, {
      ...{ orderId, cause },
      lost: share(amount / paid),
      remaining: share(Math.max(1 - rows[0]!.returned / paid, 0)),
    });
  }

  /** @param db The transaction. @param orderId The order. @param id A return. @returns It, locked. @throws {StoreError} If it is over. */
  async #openReturn(db: Db, orderId: string, id: string) {
    const opened = await db
      .selectFrom("return")
      .selectAll()
      .where("id", "=", id)
      .where("order_id", "=", orderId)
      .forUpdate()
      .executeTakeFirst();
    if (!opened) throw notFound("Unknown return");
    if (opened.status !== "REQUESTED") throw notAllowed("This return is over");
    return opened;
  }

  /**
   * Compute what to give back for units that came back. A customer who keeps nothing gets all
   * their money, the shipping included.
   *
   * @param db The transaction.
   * @param order The order, before they are taken off it.
   * @param units How many came back, by line.
   * @returns The amount, never more than what is left to refund.
   */
  async #dueFor(
    db: Db,
    order: { id: string; currency_code: string; lines: readonly OrderLineRecord[] },
    units: ReadonlyMap<string, number>,
  ): Promise<number> {
    const currency = order.currency_code;
    const payments = await db
      .selectFrom("payment")
      .select(["amount", "refunded"])
      .where("order_id", "=", order.id)
      .where("status", "=", "PAID")
      .execute();
    const left = payments.reduce((sum, { amount, refunded }) => sum + amount - refunded, 0);
    const keepsNothing = order.lines.every(
      (line) => line.current_quantity === (units.get(line.id) ?? 0),
    );
    if (keepsNothing) return roundMoney(left, currency);
    const due = order.lines.reduce((sum, line) => {
      const { total, quantity, current_quantity: before } = line;
      const after = before - (units.get(line.id) ?? 0);
      // From the whole line each time: the returns of its units add up to its exact price.
      const worth = (count: number) => roundMoney((total * count) / quantity, currency);
      return sum + worth(before) - worth(after);
    }, 0);
    return roundMoney(Math.min(due, left), currency);
  }

  /** @param db The transaction. @param orderId The order. @param change What changes. @returns The id of the change. */
  async #record(
    db: Db,
    orderId: string,
    change: {
      kind: "CANCELLATION" | "RETURN";
      status: "REQUESTED" | "CONFIRMED";
      by: string | null;
      difference: number;
      lines: readonly LineQuantity[];
    },
  ): Promise<string> {
    const id = newId("change");
    const { kind, status, by: created_by, difference } = change;
    const confirmed_at = status === "CONFIRMED" ? new Date() : null;
    await db
      .insertInto("order_change")
      .values({ id, order_id: orderId, kind, status, created_by, difference, confirmed_at })
      .execute();
    const lines = change.lines.filter(({ quantity }) => quantity > 0);
    if (lines.length > 0) {
      await db
        .insertInto("order_change_line")
        .values(
          lines.map((line) => ({
            ...{ order_change_id: id, order_line_id: line.id, quantity: -line.quantity },
          })),
        )
        .execute();
    }
    return id;
  }

  /**
   * Ask a supplier to cancel an order.
   *
   * @param order The order there.
   * @returns False when an operator has to do it in the portal.
   * @throws {StoreError} If the supplier refuses.
   */
  async #cancelAtSupplier(order: {
    supplier_id: string | null;
    supplier_ref: string | null;
  }): Promise<boolean> {
    try {
      const gateway = await this.deps.supplierOrders.gatewayOf(order);
      if (!gateway.capabilities().cancel) return false;
      await gateway.cancelOrder(order.supplier_ref!);
      return true;
    } catch (error) {
      if (error instanceof SupplierError && !error.retryable) {
        throw notAllowed("The supplier can no longer cancel this order");
      }
      return false;
    }
  }
}

/** @param items Units of lines, where one may come twice. @returns One entry per line. */
function merge(items: readonly LineQuantity[]): LineQuantity[] {
  const units = new Map<string, number>();
  for (const { id, quantity } of items) units.set(id, (units.get(id) ?? 0) + quantity);
  return [...units].flatMap(([id, quantity]) => (quantity > 0 ? [{ id, quantity }] : []));
}

/** @param db The transaction. @param orderId An order. @returns What was paid for it, and what went back: refunds and lost disputes. */
function returnedTo(db: Db, orderId: string) {
  return sql<{ paid: number; returned: number }>`
    select
      (select coalesce(sum(amount), 0) from payment
        where order_id = ${orderId} and status = 'PAID') as paid,
      (select coalesce(sum(amount), 0) from refund
        where order_id = ${orderId} and status = 'DONE')
      + (select coalesce(sum(amount), 0) from payment_dispute
        where order_id = ${orderId} and status = 'LOST') as returned`.execute(db);
}

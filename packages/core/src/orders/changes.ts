import { type FulfilmentStage, roundMoney } from "@moduler/contracts";
import { sql } from "kysely";
import type { Events } from "../events/index.js";
import type { Hooks, Kinds, LineQuantity, ProductKind } from "../kernel/index.js";
import type { RefundRecord, Refunds } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import { invalid, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { Queue } from "../platform/queue.js";
import { stableUuid } from "../platform/subject.js";
import { type Fulfilments, hasLeft } from "./fulfilments.js";
import { netTotalOf, type OrderLineRecord, type Orders } from "./orders.js";
import { issueInvoices, settleOrder } from "./settlement.js";

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send">;
  orders: Orders;
  fulfilments: Pick<Fulfilments, "of" | "reach">;
  kinds: Pick<Kinds, "partsOf">;
  refunds: Pick<Refunds, "ask">;
  hooks: Pick<Hooks, "call">;
  events: Pick<Events, "publish">;
}

/** What changes an order after it was placed: a cancellation, what comes back, a refund. */
export class OrderChanges {
  /** @param deps The orders and what follows a change. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Cancel an order that has not left. Its money goes back in a moment.
   *
   * @param id The order.
   * @param by The operator; null when the customer withdrew.
   * @throws {StoreError} If a part of it has left, or if a module refuses.
   */
  async cancel(id: string, by: string | null = null): Promise<void> {
    const { db, changes, queue, orders, fulfilments, kinds, hooks } = this.deps;
    const known = await orders.read(id);
    if (known.status === "CANCELLED") return;
    assertHere(await fulfilments.of(id));
    // The services are asked first: a transaction never waits for them.
    const ends: Awaited<ReturnType<ProductKind["cancel"]>>[] = [];
    for (const { kind, order } of kinds.partsOf(known)) {
      ends.push(await kind.cancel(db, { order, by }));
    }
    await changes.run(async (transaction) => {
      if ((await orders.lock(transaction, id)).status === "CANCELLED") return;
      const order = await orders.read(id, transaction);
      const parts = await fulfilments.of(id, transaction);
      assertHere(parts);
      for (const end of ends) await end(transaction);
      for (const { kind, stage } of parts) {
        if (stage === "CANCELLED") continue;
        const source = by ? "operator" : "store";
        await fulfilments.reach(transaction, order, {
          ...{ kind, stage: "CANCELLED", source, operatorId: by },
        });
      }
      const lines = order.lines.map((line) => ({ id: line.id, quantity: line.current_quantity }));
      const about = { kind: "CANCELLATION" as const, status: "CONFIRMED" as const, by };
      await this.#record(transaction, id, { ...about, lines, difference: -order.total });
      await hooks.call("order.cancelled", transaction, { order });
      const lost = { cause: `cancel:${id}`, lost: netTotalOf(order), remaining: 0 };
      await hooks.call("order.value_lost", transaction, { order, ...lost });
      await orders.cancel(transaction, id, by);
      await queue.send(transaction, settleOrder, { id });
    });
  }

  /**
   * Write down that units are about to come back. The module that receives them confirms it.
   *
   * @param db The transaction.
   * @param orderId The order, locked.
   * @param about What comes back, and who says so; null for the customer.
   * @returns The id of the change.
   * @throws {StoreError} If more comes back than was bought.
   */
  async propose(
    db: Db,
    orderId: string,
    { lines, by }: { lines: readonly LineQuantity[]; by: string | null },
  ): Promise<string> {
    const order = await this.deps.orders.read(orderId, db);
    if (order.status === "CANCELLED") throw notAllowed("This order is cancelled");
    if (!lines.some(({ quantity }) => quantity > 0)) throw invalid("Choose what comes back");
    const coming = await db
      .selectFrom("order_change_line as line")
      .innerJoin("order_change as change", "change.id", "line.order_change_id")
      .select(["line.order_line_id as id", "line.quantity"])
      .where("change.order_id", "=", orderId)
      .where("change.status", "=", "REQUESTED")
      .execute();
    for (const { id, quantity } of lines) {
      const line = order.lines.find((one) => one.id === id);
      if (!line) throw notFound("Unknown order item");
      const known = coming.reduce((all, one) => all - (one.id === id ? one.quantity : 0), 0);
      if (quantity > line.current_quantity - known) {
        throw notAllowed("More items come back than were bought");
      }
    }
    const about = { kind: "RETURN" as const, status: "REQUESTED" as const, by, difference: 0 };
    return this.#record(db, orderId, { ...about, lines });
  }

  /**
   * Take units that came back off an order, and give their money back.
   *
   * @param db The transaction.
   * @param orderId The order, locked.
   * @param change What {@link propose} returned, what really came back, and who says so.
   */
  async confirm(
    db: Db,
    orderId: string,
    change: { id: string; lines: readonly LineQuantity[]; by: string; note: string },
  ): Promise<void> {
    const { orders, refunds } = this.deps;
    const order = await orders.read(orderId, db);
    const units = new Map(change.lines.map((one) => [one.id, one.quantity]));
    const amount = await this.#dueFor(db, order, units);
    await db
      .updateTable("order_change")
      .set({ status: "CONFIRMED", confirmed_at: new Date(), difference: -amount })
      .where("id", "=", change.id)
      .execute();
    await orders.take(db, orderId, units);
    if (amount <= 0) return;
    const { note, by: createdBy } = change;
    await refunds.ask(db, { orderId, amount, key: `change:${change.id}`, note, createdBy });
  }

  /** @param db The transaction. @param id A change that was proposed, and does not come. */
  async drop(db: Db, id: string): Promise<void> {
    await db
      .updateTable("order_change")
      .set({ status: "CANCELLED" })
      .where("id", "=", id)
      .where("status", "=", "REQUESTED")
      .execute();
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
   * Tell the modules what an order has lost, as a share of what its lines are worth.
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
    await this.deps.hooks.call("order.value_lost", db, {
      ...{ order, cause },
      lost: share(amount / paid),
      remaining: share(Math.max(1 - rows[0]!.returned / paid, 0)),
    });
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
}

/** @param parts The parts of an order. @throws {StoreError} If one has left the store. */
function assertHere(parts: readonly { stage: FulfilmentStage | null }[]): void {
  if (parts.some(({ stage }) => hasLeft(stage))) {
    throw notAllowed("A shipped order cannot be cancelled; open a return instead");
  }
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

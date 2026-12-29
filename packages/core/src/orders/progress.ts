import {
  type FulfilmentStage,
  type StoreConfig,
  SupplierError,
  type SupplierOrderRequest,
  type Tracking,
} from "@moduler/config";
import type { Commissions } from "../affiliates/index.js";
import type { Alerts } from "../alerts/index.js";
import type { Events } from "../events/index.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import { defineJob, type Queue } from "../platform/queue.js";
import { stableUuid } from "../platform/subject.js";
import type { Stock } from "../stock/index.js";
import {
  hasLeft,
  OWN,
  type StageOutcome,
  type SupplierOrderRecord,
  type SupplierOrders,
  type Suppliers,
} from "../supply/index.js";
import { isFirstTime } from "../webhooks/index.js";
import { stageEventId } from "./event-ids.js";
import { type OrderAddressRecord, type Orders, stockOf, type WholeOrder } from "./orders.js";
import { withdrawalEnd } from "./withdrawal-period.js";

/** Sends a paid order to its supplier. */
export const handOff = defineJob<{ id: string }>("hand-off");
/** Asks a supplier where an order is. */
export const readProgress = defineJob<{ id: string; source: "callback" | "poll" }>(
  "read-progress",
  { tries: 4 },
);

const MINUTE_MS = 60_000;
const FIRST_RETRY_MINUTES = 5;
const MAX_RETRY_MINUTES = 60;

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send" | "sendAll">;
  orders: Orders;
  suppliers: Suppliers;
  supplierOrders: SupplierOrders;
  stock: Pick<Stock, "ship">;
  commissions: Pick<Commissions, "schedule">;
  events: Pick<Events, "publish">;
  alerts: Pick<Alerts, "raise">;
  logger: { error(message: unknown, context?: object): void };
  config: Pick<StoreConfig, "handoff" | "returns" | "identity">;
}

/** Follows the orders at their supplier, from the moment when they are paid to their delivery. */
export class OrderProgress {
  /** @param deps The orders, the suppliers and what follows a stage. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Send an order to its supplier, once.
   *
   * @param id The order at the supplier.
   */
  async send(id: string): Promise<void> {
    const { db, changes, orders, suppliers, supplierOrders } = this.deps;
    const claimed = await changes.run(async (transaction) => {
      const supplierOrder = await supplierOrders.claim(transaction, id);
      if (!supplierOrder) return null;
      const order = await orders.read(supplierOrder.order_id, transaction);
      const supplier = await supplierOrders.supplierOf(supplierOrder, transaction);
      if (supplier.adapter_key !== OWN) return { supplierOrder, order, supplier };
      // Nobody else to tell: the order waits for the operators, who prepare it.
      const author = { source: "store" as const };
      const outcome = await supplierOrders.received(transaction, supplierOrder, null, author);
      await this.announce(transaction, order, outcome);
      return null;
    });
    if (!claimed) return;
    const { supplierOrder, order, supplier } = claimed;
    let ref: string;
    try {
      const request = {
        idempotencyKey: supplierOrder.idempotency_key,
        reference: String(order.number),
        shippingMethodCode: order.shippings[0]?.method_code ?? "",
        recipient: recipientOf(order.recipient),
        lines: await supplierOrders.contentOf(db, id),
      };
      ({ ref } = await suppliers.gateway(supplier).placeOrder(request));
    } catch (error) {
      await this.#notSent(supplierOrder, order.number, error as Error);
      return;
    }
    await changes.run(async (transaction) => {
      const locked = await supplierOrders.lock(transaction, { id });
      const author = { source: "callback" as const };
      const outcome = await supplierOrders.received(transaction, locked!, ref, author);
      await this.announce(transaction, order, outcome);
    });
  }

  /**
   * Write down that an operator placed an order in the portal of the supplier.
   *
   * @param id The order at the supplier.
   * @param ref Its number there.
   * @param operatorId Who did.
   */
  async placedByHand(id: string, ref: string, operatorId: string): Promise<void> {
    await this.#change({ id }, (db, supplierOrder) =>
      this.deps.supplierOrders.received(db, supplierOrder, ref, { source: "operator", operatorId }),
    );
  }

  /**
   * Move an order to a stage, by hand.
   *
   * @param orderId The order.
   * @param stage The stage.
   * @param parcel Its parcel, if it is known.
   * @param operatorId Who says so.
   */
  async move(
    orderId: string,
    stage: Exclude<FulfilmentStage, "CANCELLED">,
    parcel: Tracking | undefined,
    operatorId: string,
  ): Promise<void> {
    await this.#change({ orderId }, (db, supplierOrder) =>
      this.deps.supplierOrders.move(db, supplierOrder, stage, parcel, operatorId),
    );
  }

  /**
   * Correct a parcel.
   *
   * @param orderId The order.
   * @param id The parcel.
   * @param parcel What it should be.
   */
  async correctParcel(orderId: string, id: string, parcel: Tracking): Promise<void> {
    await this.deps.supplierOrders.correctParcel(orderId, id, parcel);
  }

  /**
   * Read a message of a supplier.
   *
   * @param rawBody The exact body.
   * @param headers The headers.
   * @returns False when no supplier of the store signed it.
   */
  async receive(
    rawBody: string,
    headers: Readonly<Record<string, string | undefined>>,
  ): Promise<boolean> {
    const { suppliers, changes, queue } = this.deps;
    for (const supplier of await suppliers.list()) {
      if (!suppliers.canCall(supplier)) continue;
      const callback = suppliers.gateway(supplier).verifyCallback(rawBody, headers);
      if (!callback) continue;
      await changes.run(async (db) => {
        const source = `supplier:${supplier.id}`;
        if (!(await isFirstTime(db, source, callback.externalEventId))) return;
        const order = await db
          .selectFrom("supplier_order")
          .select("id")
          .where("supplier_id", "=", supplier.id)
          .where("supplier_ref", "=", callback.supplierRef)
          .executeTakeFirst();
        if (order) await queue.send(db, readProgress, { id: order.id, source: "callback" });
      });
      return true;
    }
    return false;
  }

  /** Ask the suppliers where the orders are, for those that do not call or whose call was lost. */
  async followAll(): Promise<void> {
    const { db, queue } = this.deps;
    const open = await db
      .selectFrom("supplier_order")
      .select("id")
      .where("handoff_status", "=", "SUBMITTED")
      .where("stage", "in", ["RECEIVED", "PREPARING", "SHIPPED"])
      .execute();
    await queue.sendAll(
      db,
      readProgress,
      open.map(({ id }) => ({ id, source: "poll" as const })),
    );
  }

  /** @param id The order at the supplier. @param source How its change was learnt. */
  async refresh(id: string, source: "callback" | "poll"): Promise<void> {
    const { db, supplierOrders } = this.deps;
    const known = await db
      .selectFrom("supplier_order")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!known?.supplier_ref) return;
    const gateway = await supplierOrders.gatewayOf(known);
    if (!gateway.capabilities().tracking) return;
    const snapshot = await gateway.getOrderSnapshot(known.supplier_ref);
    await this.#change(
      { id },
      (transaction, supplierOrder) =>
        supplierOrders.apply(transaction, supplierOrder, snapshot, source),
      snapshot.holdReason,
    );
  }

  /** @param id An order whose progress could not be read. @param error The last reason. The next run tries again. */
  async notRead(id: string, error: Error): Promise<void> {
    if (error instanceof SupplierError) return;
    await this.deps.alerts.raise("progressNotSaved", { id, error: error.message });
  }

  /** @param now The moment. Tells the operators which orders wait for too long. */
  async alertWaiting(now: Date = new Date()): Promise<void> {
    const { db, alerts, config } = this.deps;
    const hours = config.handoff.alertAfterHours;
    const waiting = await db
      .selectFrom("supplier_order as waiting")
      .innerJoin("order", "order.id", "waiting.order_id")
      .select(["waiting.id", "order.number"])
      .where("waiting.handoff_status", "in", ["UNROUTED", "PENDING", "IN_MANUAL_QUEUE"])
      .where("waiting.created_at", "<", new Date(now.getTime() - hours * 60 * MINUTE_MS))
      .where((where) =>
        where.or([
          where("waiting.alerted_at", "is", null),
          where("waiting.alerted_at", "<=", new Date(now.getTime() - 24 * 60 * MINUTE_MS)),
        ]),
      )
      .execute();
    for (const { number } of waiting) await alerts.raise("orderWaiting", { number, hours });
    await db
      .updateTable("supplier_order")
      .set({ alerted_at: now })
      .where("id", "=", anyOf(waiting.map(({ id }) => id)))
      .execute();
  }

  /**
   * Tell what an order has just reached, and do what follows. All of it is kept, or nothing.
   *
   * @param db The transaction that changed the order.
   * @param order The order.
   * @param outcome What it brought.
   * @param holdReason Why the supplier stopped.
   */
  async announce(
    db: Db,
    order: WholeOrder,
    { stage, timesBefore, occurredAt, hasStopped, source }: StageOutcome,
    holdReason?: string,
  ): Promise<void> {
    const { events, alerts, stock, commissions, config } = this.deps;
    const { number } = order;
    if (hasStopped) await alerts.raise("orderOnHold", { number, reason: holdReason ?? "–" }, db);
    if (!stage) return;
    const about = { subjectId: order.subject_id, customerId: order.customer_id, occurredAt };
    const reference = { order_id: order.id, order_number: number };
    await events.publish(
      {
        ...{ ...about, name: "order.stage_changed" as const },
        eventId: stageEventId(order.id, stage, timesBefore),
        properties: { ...reference, stage },
      },
      db,
    );
    if (stage === "CANCELLED" && (source === "callback" || source === "poll")) {
      // The customer still waits for their order: an operator sends it otherwise, or cancels it.
      await alerts.raise("orderOnHold", { number, reason: "CANCELLED" }, db);
    }
    // A supplier may tell the delivery alone. What has left already is not counted again.
    if (hasLeft(stage)) await stock.ship(db, stockOf(order));
    if (stage === "SHIPPED") {
      await events.publish(
        {
          ...{ ...about, name: "order.shipped" as const, properties: reference },
          eventId: stableUuid(`order.shipped:${order.id}`),
        },
        db,
      );
    }
    if (stage !== "DELIVERED") return;
    const product_ids = [...new Set(order.lines.flatMap(({ product_id }) => product_id ?? []))];
    await events.publish(
      {
        ...{ ...about, name: "order.delivered" as const },
        eventId: stableUuid(`order.delivered:${order.id}`),
        properties: { ...reference, product_ids },
      },
      db,
    );
    const { returns, identity } = config;
    const end = withdrawalEnd(occurredAt, returns.windowDays, identity.timeZone);
    await commissions.schedule(db, order.id, end);
  }

  /** @param by The order. @param work What changes it. @param holdReason Why the supplier stopped. */
  async #change(
    by: { orderId: string } | { id: string },
    work: (db: Db, order: SupplierOrderRecord) => Promise<StageOutcome>,
    holdReason?: string,
  ): Promise<void> {
    const { changes, orders, supplierOrders } = this.deps;
    await changes.run(async (db) => {
      const supplierOrder = await supplierOrders.lock(db, by);
      if (!supplierOrder) throw notFound("Unknown order");
      const outcome = await work(db, supplierOrder);
      if (!outcome.stage && !outcome.hasStopped) return;
      const order = await orders.read(supplierOrder.order_id, db);
      await this.announce(db, order, outcome, holdReason);
    });
  }

  /** @param supplierOrder The order. @param number Its number. @param error Why the supplier does not have it. */
  async #notSent({ id, attempts }: SupplierOrderRecord, number: number, error: Error) {
    const { changes, supplierOrders, queue, alerts, logger, config } = this.deps;
    const isKnown = error instanceof SupplierError;
    if (!isKnown) logger.error(error, { doing: "Sending an order to its supplier" });
    // An unknown error may quote the request, which holds the address of the customer.
    const message = isKnown ? error.message : `Unexpected ${error.name}`;
    const canRetry = (!isKnown || error.retryable) && attempts < config.handoff.attempts;
    const minutes = Math.min(FIRST_RETRY_MINUTES * 2 ** (attempts - 1), MAX_RETRY_MINUTES);
    const next = canRetry ? new Date(Date.now() + minutes * MINUTE_MS) : null;
    await changes.run(async (db) => {
      await supplierOrders.failed(db, id, message, next);
      if (next) await queue.send(db, handOff, { id }, next);
      else await alerts.raise("orderByHand", { number }, db);
    });
  }
}

/** @param address Where an order goes. @returns It, as the suppliers read it. */
function recipientOf(address: OrderAddressRecord | null): SupplierOrderRequest["recipient"] {
  if (!address) throw new SupplierError("The address of the order was erased", false);
  const { company, address_2, province, phone } = address;
  return {
    firstName: address.first_name,
    lastName: address.last_name,
    ...(company && { company }),
    address1: address.address_1,
    ...(address_2 && { address2: address_2 }),
    postalCode: address.postal_code,
    city: address.city,
    ...(province && { province }),
    countryCode: address.country_code,
    ...(phone && { phone }),
  };
}

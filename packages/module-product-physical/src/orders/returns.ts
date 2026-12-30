import {
  anyOf,
  type CoreServices,
  defineJob,
  hasLeft,
  invalid,
  type LineQuantity,
  newId,
  notAllowed,
  notFound,
  type OwnAlerts,
  type OwnChanges,
  stockOf,
} from "@moduler/sdk/feature";
import type { Stock } from "../stock/stock.ts";
import type { SupplierOrders } from "../supply/supplier-orders.ts";
import type { PhysicalDb as Db, PhysicalTables } from "../tables.ts";

/** Opens a return at the supplier. */
export const openReturn = defineJob<{ id: string }>("open-return", { tries: 5 });

/** The first attempt is made at once; the job only repeats it when it failed. */
const OPEN_AGAIN_MS = 60_000;

interface Dependencies extends Pick<CoreServices, "queue" | "orders" | "orderChanges"> {
  db: Db;
  changes: OwnChanges<PhysicalTables>;
  supplierOrders: SupplierOrders;
  stock: Pick<Stock, "restock">;
  alerts: OwnAlerts;
}

/** The parcels that customers send back. The core keeps what an order still holds, and its money. */
export class Returns {
  private readonly deps: Dependencies;

  /** @param deps The orders, their supplier and the stock. */
  constructor(deps: Dependencies) {
    this.deps = deps;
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
  async request(
    orderId: string,
    items: readonly LineQuantity[],
    { by = null, statementId = null }: { by?: string | null; statementId?: string | null } = {},
  ): Promise<string> {
    const { changes, orders, orderChanges, supplierOrders, queue } = this.deps;
    const opened = await changes.run(async (db) => {
      await orders.lock(db, orderId);
      if (!hasLeft(await supplierOrders.stageOf(db, { order_id: orderId }))) {
        throw notAllowed("Only an order that was shipped can come back");
      }
      const lines = merge(items);
      const order_change_id = await orderChanges.propose(db, orderId, { lines, by });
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
          lines.map((line) => ({
            ...{ return_id: id, order_line_id: line.id, quantity: line.quantity },
          })),
        )
        .execute();
      await queue.send(db, openReturn, { id }, new Date(Date.now() + OPEN_AGAIN_MS));
      return id;
    });
    // At once, so that the customer reads where to send the parcel. The job repeats what failed.
    await this.open(opened).catch(() => undefined);
    return opened;
  }

  /** @param id A return. @returns What the supplier says to do, or null. */
  async instructionsOf(id: string): Promise<string | null> {
    const row = await this.deps.db
      .selectFrom("return")
      .select("instructions")
      .where("id", "=", id)
      .executeTakeFirst();
    return row?.instructions || null;
  }

  /**
   * Open a return at the supplier. An operator does it when the supplier cannot.
   *
   * @param id The return.
   */
  async open(id: string): Promise<void> {
    const { db, supplierOrders, alerts } = this.deps;
    const opened = await db
      .selectFrom("return as back")
      .innerJoin("order", "order.id", "back.order_id")
      .innerJoin("supplier_order as sent", "sent.order_id", "order.id")
      .select(["sent.supplier_id", "sent.supplier_ref", "sent.handoff_status"])
      .select(["order.number", "back.instructions"])
      .where("back.id", "=", id)
      .where("back.status", "=", "REQUESTED")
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
  async notOpened(id: string): Promise<void> {
    const { db, alerts } = this.deps;
    const order = await db
      .selectFrom("return as back")
      .innerJoin("order", "order.id", "back.order_id")
      .select("order.number")
      .where("back.id", "=", id)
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
  async receive(
    orderId: string,
    id: string,
    items: readonly LineQuantity[] | null,
    { by, isSellable }: { by: string; isSellable: boolean },
  ): Promise<void> {
    const { changes, orders, orderChanges, stock } = this.deps;
    await changes.run(async (db) => {
      await orders.lock(db, orderId);
      const { order_change_id } = await this.#lock(db, orderId, id);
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
      await db
        .updateTable("return")
        .set({ status: "RECEIVED", received_at: new Date() })
        .where("id", "=", id)
        .execute();
      const { lines } = await orders.read(orderId, db);
      const change = { id: order_change_id, lines: received, by, note: "Return received" };
      await orderChanges.confirm(db, orderId, change);
      if (!isSellable) return;
      const units = new Map(received.map((one) => [one.id, one.quantity]));
      const back = lines.map((line) => ({ ...line, current_quantity: units.get(line.id) ?? 0 }));
      await stock.restock(db, stockOf({ lines: back }));
    });
  }

  /** @param orderId The order. @param id A return that does not come. */
  async cancel(orderId: string, id: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      await this.deps.orders.lock(db, orderId);
      const { order_change_id } = await this.#lock(db, orderId, id);
      await db.updateTable("return").set({ status: "CANCELLED" }).where("id", "=", id).execute();
      await this.deps.orderChanges.drop(db, order_change_id);
    });
  }

  /** @param orderId An order. @returns What comes back from it, the first one first. */
  async ofOrder(orderId: string) {
    const { db } = this.deps;
    const [returns, lines] = await Promise.all([
      db
        .selectFrom("return")
        .select(["id", "status", "instructions", "created_at", "received_at"])
        .where("order_id", "=", orderId)
        .orderBy("created_at")
        .execute(),
      db
        .selectFrom("return_line as line")
        .innerJoin("return as back", "back.id", "line.return_id")
        .selectAll("line")
        .where("back.order_id", "=", orderId)
        .execute(),
    ]);
    return returns.map((one) => ({
      ...one,
      lines: lines.flatMap(({ return_id, ...line }) => (return_id === one.id ? [line] : [])),
    }));
  }

  /** @param db The database. @param orderIds The orders of someone. @returns Their parcels, both ways. */
  async export(db: Db, orderIds: readonly string[]) {
    const orders = anyOf(orderIds);
    return {
      parcels: await db
        .selectFrom("shipment")
        .innerJoin("supplier_order as sent", "sent.id", "shipment.supplier_order_id")
        .selectAll("shipment")
        .select("sent.order_id")
        .where("sent.order_id", "=", orders)
        .execute(),
      returns: await db.selectFrom("return").selectAll().where("order_id", "=", orders).execute(),
    };
  }

  /** @param db The transaction. @param orderId The order. @param id A return. @returns It, locked. @throws {StoreError} If it is over. */
  async #lock(db: Db, orderId: string, id: string) {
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
}

/** @param items Units of lines, where one may come twice. @returns One entry per line. */
function merge(items: readonly LineQuantity[]): LineQuantity[] {
  const units = new Map<string, number>();
  for (const { id, quantity } of items) units.set(id, (units.get(id) ?? 0) + quantity);
  return [...units].flatMap(([id, quantity]) => (quantity > 0 ? [{ id, quantity }] : []));
}

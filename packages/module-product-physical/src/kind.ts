import {
  conflict,
  type CoreServices,
  notAllowed,
  type OwnAlerts,
  type ProductKind,
  sql,
  stockOf,
} from "@moduler/sdk/feature";
import { SupplierError } from "@moduler/sdk/service";
import type { PhysicalFields } from "./fields.ts";
import type { OrderProgress } from "./orders/progress.ts";
import type { Returns } from "./orders/returns.ts";
import type { PhysicalSettings } from "./settings.ts";
import type { ShippingQuotes } from "./shipping/quotes.ts";
import { readStock, type Stock } from "./stock/stock.ts";
import type { SupplierOrders } from "./supply/supplier-orders.ts";
import type { PhysicalDb as Db, PhysicalTables } from "./tables.ts";

interface Dependencies extends Pick<CoreServices, "logger"> {
  settings: PhysicalSettings;
  alerts: OwnAlerts;
  fields: PhysicalFields;
  stock: Stock;
  quotes: ShippingQuotes;
  supplierOrders: SupplierOrders;
  progress: OrderProgress;
  returns: Returns;
}

/**
 * Say how the store sells what it ships.
 *
 * @param deps The services of the module.
 * @returns What the core asks about these products.
 */
export function physicalKind(deps: Dependencies): ProductKind<PhysicalTables> {
  const { settings, alerts, fields, stock, quotes, supplierOrders, progress, returns } = deps;
  return {
    available: (db, { ids }) => readStock(db, ids),
    missing: (db, { id }) => fields.missing(db, id),
    deliveries: (db, request) => quotes.available(db, request),
    freeDeliveryFrom: (currency) => settings.freeOver[currency] ?? null,
    place: (db, { order, shipping }) =>
      supplierOrders.prepare(db, {
        ...{ orderId: order.id, currencyCode: order.currency_code, parts: stockOf(order) },
        shipping: shipping && { methodId: shipping.quote.methodId, cost: shipping.quote.cost },
      }),
    reserve: (db, { order }) => stock.reserve(db, stockOf(order)),
    fulfil: (db, { order }) => progress.release(db, order),
    async cancel(db, { order }) {
      const { id: orderId, number } = order;
      const before = await db
        .selectFrom("supplier_order")
        .selectAll()
        .where("order_id", "=", orderId)
        .executeTakeFirst();
      if (!before) return async () => undefined;
      const isStopped = (await supplierOrders.stageOf(db, before)) === "CANCELLED";
      const ref = isStopped ? null : before.supplier_ref;
      const isTold =
        ref === null || (await cancelAtSupplier(supplierOrders, before.supplier_id, ref));
      return async (transaction) => {
        const locked = await supplierOrders.lock(transaction, { orderId });
        if (!locked) return;
        if (locked.supplier_ref !== before.supplier_ref) {
          throw conflict("The order was sent to the supplier meanwhile: try again");
        }
        await supplierOrders.cancel(transaction, locked);
        await stock.release(transaction, stockOf(order));
        if (isTold) return;
        await alerts.raise("cancelAtSupplier", { number, reference: ref! }, transaction);
      };
    },
    async takeBack(_db, { order, items, statementId }) {
      const id = await returns.request(order.id, items, { statementId });
      return { instructions: await returns.instructionsOf(id) };
    },
    parcels: (db, { orderId }) => parcelsOf(db, orderId),
  };
}

/**
 * Ask a supplier to cancel an order.
 *
 * @param supplierOrders What talks to the suppliers.
 * @param supplier_id The supplier.
 * @param ref The number of the order there.
 * @returns False when an operator has to do it in the portal.
 * @throws {StoreError} If the supplier refuses.
 */
async function cancelAtSupplier(
  supplierOrders: SupplierOrders,
  supplier_id: string | null,
  ref: string,
): Promise<boolean> {
  try {
    const gateway = await supplierOrders.gatewayOf({ supplier_id });
    if (!gateway.capabilities().cancel) return false;
    await gateway.cancelOrder(ref);
    return true;
  } catch (error) {
    if (error instanceof SupplierError && !error.retryable) {
      throw notAllowed("The supplier can no longer cancel this order");
    }
    return false;
  }
}

/** @param db The database. @param orderId An order. @returns How to follow its parcels. */
async function parcelsOf(db: Db, orderId: string) {
  const rows = await db
    .selectFrom("supplier_order as sent")
    .leftJoin("shipment", "shipment.supplier_order_id", "sent.id")
    .select(["sent.planned_delivery_at", "shipment.carrier", "shipment.tracking_url as url"])
    .select("shipment.tracking_number as number")
    .where("sent.order_id", "=", orderId)
    .orderBy("shipment.created_at")
    .execute();
  return {
    parcels: rows.flatMap(({ carrier, number, url }) =>
      carrier && number ? [{ carrier, number, url }] : [],
    ),
    plannedAt: rows[0]?.planned_delivery_at ?? null,
  };
}

/**
 * Compute what the orders of some days cost to buy.
 *
 * @param db The database.
 * @param period The first moment, the moment after the last one, the clock and the currency.
 * @returns The amounts, by day.
 */
export async function costsOfDays(
  db: Db,
  {
    start,
    end,
    timeZone,
    currency,
  }: { start: Date; end: Date; timeZone: string; currency: string },
): Promise<Map<string, number>> {
  const { rows } = await sql<{ day: string; cost: number }>`
    select to_char(o.created_at at time zone ${timeZone}, 'YYYY-MM-DD') as day,
      sum(line.unit_cost * line.quantity) as cost
    from ${sql.table("supplier_order")} sent
    join "order" o on o.id = sent.order_id
    join ${sql.table("supplier_order_line")} line on line.supplier_order_id = sent.id
    where o.created_at >= ${start} and o.created_at < ${end} and line.currency_code = ${currency}
      and o.status <> 'CANCELLED' and sent.handoff_status <> 'CANCELLED'
    group by 1`.execute(db);
  return new Map(rows.map(({ day, cost }) => [day, cost]));
}

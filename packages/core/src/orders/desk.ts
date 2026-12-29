import type { FulfilmentStage } from "@moduler/config";
import { sql } from "kysely";
import { anyOf, anywhere, type Db } from "../platform/database.js";
import type { Orders } from "./orders.js";

/** Which orders an operator looks for. */
export interface OrderSearch {
  /** A number, an email or a name. */
  q?: string;
  status?: "OPEN" | "CANCELLED";
  stage?: FulfilmentStage;
  customerId?: string;
  limit: number;
  offset: number;
}

/** An order in the list of the admin. */
export interface OrderRow {
  id: string;
  number: number;
  status: "OPEN" | "CANCELLED";
  stage: FulfilmentStage | null;
  handoff_status: string | null;
  /** What the store has received, and what it gave back. */
  paid: number;
  refunded: number;
  email: string;
  name: string | null;
  total: number;
  currency_code: string;
  created_at: Date;
}

/** Shows the orders to the operators. */
export class OrderDesk {
  /** @param deps The database and the orders. */
  constructor(private readonly deps: { db: Db; orders: Pick<Orders, "read"> }) {}

  /** @param search Which ones. @returns The orders, the last one first, and how many match. */
  async list(search: OrderSearch): Promise<{ orders: OrderRow[]; count: number }> {
    const { db } = this.deps;
    const { q, status, stage, customerId, limit, offset } = search;
    const number = q && /^#?\d{1,15}$/.test(q) ? Number(q.replace("#", "")) : null;
    const text = q ? anywhere(q) : null;
    const where = sql`
      ${status ? sql`o.status = ${status}` : sql`true`}
      and ${stage ? sql`s.stage = ${stage}` : sql`true`}
      and ${customerId ? sql`o.customer_id = ${customerId}` : sql`true`}
      and ${
        number !== null
          ? sql`o.number = ${number}`
          : text
            ? sql`(o.email ilike ${text} or a.first_name || ' ' || a.last_name ilike ${text})`
            : sql`true`
      }`;
    const from = sql`"order" o
      left join supplier_order s on s.order_id = o.id
      left join order_address a on a.order_id = o.id and a.kind = 'SHIPPING'`;
    const [{ rows: orders }, { rows: counted }] = await Promise.all([
      sql<OrderRow>`
        select o.id, o.number, o.status, s.stage, s.handoff_status, o.email, o.total,
          o.currency_code, o.created_at, nullif(trim(a.first_name || ' ' || a.last_name), '') as name,
          coalesce(p.paid, 0) as paid, coalesce(p.refunded, 0) as refunded
        from ${from}
        left join lateral (
          select sum(amount) filter (where paid_at is not null) as paid, sum(refunded) as refunded
          from payment where payment.order_id = o.id
        ) p on true
        where ${where} order by o.number desc limit ${limit} offset ${offset}`.execute(db),
      sql<{ count: number }>`select count(*)::int as count from ${from} where ${where}`.execute(db),
    ]);
    return { orders, count: counted[0]!.count };
  }

  /** @param id An order. @returns Everything that the operators see of it. */
  async read(id: string) {
    const { db, orders } = this.deps;
    const order = await orders.read(id);
    const [addresses, discounts, payments, refunds, changes, returns, returned, statements] =
      await Promise.all([
        db.selectFrom("order_address").selectAll().where("order_id", "=", id).execute(),
        db.selectFrom("order_discount").selectAll().where("order_id", "=", id).execute(),
        db
          .selectFrom("payment")
          .select(["id", "provider", "provider_ref", "status", "amount", "refunded"])
          .select(["currency_code", "created_at", "held_at", "paid_at", "cancelled_at"])
          .where("order_id", "=", id)
          .orderBy("created_at")
          .execute(),
        db
          .selectFrom("refund")
          .select(["id", "payment_id", "return_id", "amount", "currency_code", "status", "note"])
          .select(["created_by", "created_at", "done_at"])
          .where("order_id", "=", id)
          .orderBy("created_at")
          .execute(),
        db
          .selectFrom("order_change")
          .selectAll()
          .where("order_id", "=", id)
          .orderBy("created_at")
          .execute(),
        db
          .selectFrom("return")
          .selectAll()
          .where("order_id", "=", id)
          .orderBy("created_at")
          .execute(),
        db
          .selectFrom("return_line")
          .innerJoin("return", "return.id", "return_line.return_id")
          .selectAll("return_line")
          .where("return.order_id", "=", id)
          .execute(),
        db
          .selectFrom("withdrawal_statement")
          .selectAll()
          .where("order_id", "=", id)
          .orderBy("submitted_at")
          .execute(),
      ]);
    const [supplier_orders, invoices, disputes, withdrawn] = await Promise.all([
      readSupplierOrders(db, sql`supplier_order.order_id = ${id}`, { limit: 10, offset: 0 }),
      db
        .selectFrom("invoice")
        .select(["id", "type", "number", "issued_on", "total", "reason"])
        .where("order_id", "=", id)
        .orderBy("created_at")
        .execute(),
      db.selectFrom("payment_dispute").selectAll().where("order_id", "=", id).execute(),
      db
        .selectFrom("withdrawal_statement_line as line")
        .innerJoin("order_line", "order_line.id", "line.order_line_id")
        .select(["line.withdrawal_statement_id", "line.order_line_id", "line.quantity"])
        .where("order_line.order_id", "=", id)
        .execute(),
    ]);
    const addressOf = (kind: "SHIPPING" | "BILLING") =>
      addresses.find((address) => address.kind === kind) ?? null;
    const { recipient: _recipient, ...rest } = order;
    return {
      ...rest,
      ...{ shipping_address: addressOf("SHIPPING"), billing_address: addressOf("BILLING") },
      ...{ discounts, payments, refunds, changes, invoices, disputes },
      withdrawals: statements.map((one) => ({
        ...one,
        lines: withdrawn.filter((line) => line.withdrawal_statement_id === one.id),
      })),
      returns: returns.map((one) => ({
        ...one,
        lines: returned.filter(({ return_id }) => return_id === one.id),
      })),
      supplier_orders: supplier_orders.rows,
    };
  }

  /**
   * List the orders at the suppliers.
   *
   * @param search Those of an order, or those that an operator has to place or ship.
   * @returns The orders. Their addresses are shown only when an operator needs them.
   */
  async atSupplier(search: { orderId?: string; isQueue: boolean; limit: number; offset: number }) {
    const { db } = this.deps;
    const where = sql`
      ${search.orderId ? sql`supplier_order.order_id = ${search.orderId}` : sql`true`}
      and ${
        search.isQueue
          ? sql`(supplier_order.handoff_status = 'IN_MANUAL_QUEUE' or (
              supplier_order.handoff_status = 'BY_HAND'
              and supplier_order.stage in ('RECEIVED', 'PREPARING')))`
          : sql`true`
      }`;
    const { rows, count } = await readSupplierOrders(db, where, search);
    const ids = rows.map(({ order_id }) => order_id);
    const [orders, lines, addresses] = await Promise.all([
      db.selectFrom("order").select(["id", "number"]).where("id", "=", anyOf(ids)).execute(),
      db
        .selectFrom("order_line")
        .select(["id", "order_id", "title", "variant_title", "sku", "current_quantity as quantity"])
        .where("order_id", "=", anyOf(ids))
        .orderBy("position")
        .execute(),
      db
        .selectFrom("order_address")
        .selectAll()
        .where("order_id", "=", anyOf(ids))
        .where("kind", "=", "SHIPPING")
        .execute(),
    ]);
    const supplier_orders = rows.map((row) => ({
      ...row,
      order_number: orders.find(({ id }) => id === row.order_id)?.number,
      items: lines
        .filter(({ order_id }) => order_id === row.order_id)
        .map(({ id, title, variant_title, sku, quantity }) => ({
          ...{ id, title: [title, variant_title].filter(Boolean).join(" – "), sku, quantity },
        })),
      recipient: ["IN_MANUAL_QUEUE", "BY_HAND"].includes(row.handoff_status)
        ? addresses.find(({ order_id }) => order_id === row.order_id)
        : undefined,
    }));
    return { supplier_orders, count };
  }
}

/**
 * Read orders at the suppliers, with their lines, their parcels and their steps.
 *
 * @param db The database.
 * @param where Which ones.
 * @param page How many, and from where.
 * @returns The orders, the last one first, and how many match.
 */
async function readSupplierOrders(
  db: Db,
  where: ReturnType<typeof sql>,
  { limit, offset }: { limit: number; offset: number },
) {
  const isWanted = sql<boolean>`(${where})`;
  const [rows, { count }] = await Promise.all([
    db
      .selectFrom("supplier_order")
      .leftJoin("supplier", "supplier.id", "supplier_order.supplier_id")
      .leftJoin("shipping_method as method", "method.id", "supplier_order.shipping_method_id")
      .selectAll("supplier_order")
      .select(["supplier.name as supplier_name", "method.name as shipping_method_name"])
      .where(isWanted)
      .orderBy("supplier_order.created_at", "desc")
      .limit(limit)
      .offset(offset)
      .execute(),
    db
      .selectFrom("supplier_order")
      .select(sql<number>`count(*)::int`.as("count"))
      .where(isWanted)
      .executeTakeFirstOrThrow(),
  ]);
  const ids = anyOf(rows.map(({ id }) => id));
  const [lines, shipments, events] = await Promise.all([
    db.selectFrom("supplier_order_line").selectAll().where("supplier_order_id", "=", ids).execute(),
    db
      .selectFrom("shipment")
      .selectAll()
      .where("supplier_order_id", "=", ids)
      .orderBy("created_at")
      .execute(),
    db
      .selectFrom("order_stage_event")
      .selectAll()
      .where("supplier_order_id", "=", ids)
      .orderBy("occurred_at")
      .execute(),
  ]);
  const of = <Row extends { supplier_order_id: string }>(all: readonly Row[], id: string) =>
    all.filter(({ supplier_order_id }) => supplier_order_id === id);
  return {
    count,
    rows: rows.map((row) => ({
      ...row,
      lines: of(lines, row.id),
      shipments: of(shipments, row.id),
      stage_events: of(events, row.id),
    })),
  };
}

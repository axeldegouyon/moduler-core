import type { FulfilmentStage } from "@moduler/contracts";
import { sql } from "kysely";
import { anywhere, type Db } from "../platform/database.js";
import type { Fulfilments } from "./fulfilments.js";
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
  /** What the store has received, and what it gave back. */
  paid: number;
  refunded: number;
  email: string;
  name: string | null;
  total: number;
  currency_code: string;
  created_at: Date;
}

interface Dependencies {
  db: Db;
  orders: Pick<Orders, "read">;
  fulfilments: Pick<Fulfilments, "of">;
}

/**
 * Where an order is, as {@link Fulfilments.progress} says it: where its slowest part is, without
 * those that are cancelled.
 */
const STAGE = sql<FulfilmentStage | null>`(
  select case when bool_and(part.stage is not distinct from 'CANCELLED') then 'CANCELLED'
    when bool_or(part.stage is null) then null
    when bool_or(part.stage = 'RECEIVED') then 'RECEIVED'
    when bool_or(part.stage = 'PREPARING') then 'PREPARING'
    when bool_or(part.stage = 'SHIPPED') then 'SHIPPED' else 'DELIVERED' end
  from fulfilment part where part.order_id = o.id)`;

/** Shows the orders to the operators. */
export class OrderDesk {
  /** @param deps The database and the orders. */
  constructor(private readonly deps: Dependencies) {}

  /** @param search Which ones. @returns The orders, the last one first, and how many match. */
  async list(search: OrderSearch): Promise<{ orders: OrderRow[]; count: number }> {
    const { db } = this.deps;
    const { q, status, stage, customerId, limit, offset } = search;
    const number = q && /^#?\d{1,15}$/.test(q) ? Number(q.replace("#", "")) : null;
    const text = q ? anywhere(q) : null;
    const where = sql`
      ${status ? sql`o.status = ${status}` : sql`true`}
      and ${
        // The index of the stages finds the few that can match.
        stage
          ? sql`o.id in (select order_id from fulfilment where stage = ${stage}) and ${STAGE} = ${stage}`
          : sql`true`
      }
      and ${customerId ? sql`o.customer_id = ${customerId}` : sql`true`}
      and ${
        number !== null
          ? sql`o.number = ${number}`
          : text
            ? sql`(o.email ilike ${text} or a.first_name || ' ' || a.last_name ilike ${text})`
            : sql`true`
      }`;
    const from = sql`"order" o
      left join order_address a on a.order_id = o.id and a.kind = 'SHIPPING'`;
    const [{ rows: orders }, { rows: counted }] = await Promise.all([
      sql<OrderRow>`
        select o.id, o.number, o.status, ${STAGE} as stage, o.email, o.total,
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
    const { db, orders, fulfilments: parts } = this.deps;
    const order = await orders.read(id);
    const [addresses, discounts, payments, refunds, changes, statements, fulfilments] =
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
          .select(["id", "payment_id", "amount", "currency_code", "status", "note"])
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
          .selectFrom("withdrawal_statement")
          .selectAll()
          .where("order_id", "=", id)
          .orderBy("submitted_at")
          .execute(),
        parts.of(id),
      ]);
    const [invoices, disputes, withdrawn] = await Promise.all([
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
      ...{ discounts, payments, refunds, changes, invoices, disputes, fulfilments },
      withdrawals: statements.map((one) => ({
        ...one,
        lines: withdrawn.filter((line) => line.withdrawal_statement_id === one.id),
      })),
    };
  }
}

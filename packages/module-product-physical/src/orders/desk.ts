import { anyOf, sql } from "@moduler/sdk/feature";
import physicalModule from "../index.ts";
import type { PhysicalDb as Db } from "../tables.ts";

/** Which orders to show. */
export interface DeskSearch {
  orderId?: string;
  /** Only those that wait for an operator. */
  isQueue: boolean;
  limit: number;
  offset: number;
}

/** Shows the operators where the parcels are. */
export class PhysicalDesk {
  private readonly deps: { db: Db };

  /** @param deps The database. */
  constructor(deps: { db: Db }) {
    this.deps = deps;
  }

  /**
   * List what has to be shipped, with its lines, its parcels and its steps.
   *
   * @param search Which orders, and how many.
   * @returns The orders, the last one first, and how many match.
   */
  async list({ orderId, isQueue, limit, offset }: DeskSearch) {
    const { db } = this.deps;
    const found = db
      .selectFrom("supplier_order as sent")
      .innerJoin("fulfilment as part", (join) =>
        join.onRef("part.order_id", "=", "sent.order_id").on("part.kind", "=", physicalModule.name),
      )
      .innerJoin("order", "order.id", "sent.order_id")
      .$if(Boolean(orderId), (query) => query.where("sent.order_id", "=", orderId!))
      .$if(isQueue, (query) =>
        query.where((row) =>
          row.or([
            row("sent.handoff_status", "=", "IN_MANUAL_QUEUE"),
            row.and([
              row("sent.handoff_status", "=", "BY_HAND"),
              row("part.stage", "in", ["RECEIVED", "PREPARING"]),
            ]),
          ]),
        ),
      );
    const [rows, { count }] = await Promise.all([
      found
        .leftJoin("supplier", "supplier.id", "sent.supplier_id")
        .leftJoin("shipping_method as method", "method.id", "sent.shipping_method_id")
        .selectAll("sent")
        .select(["part.stage", "part.id as fulfilment_id", "order.number as order_number"])
        .select(["supplier.name as supplier_name", "method.name as shipping_method_name"])
        .orderBy("sent.created_at", "desc")
        .limit(limit)
        .offset(offset)
        .execute(),
      found.select(sql<number>`count(*)::int`.as("count")).executeTakeFirstOrThrow(),
    ]);
    const orders = await this.#describe(rows);
    return { orders, count };
  }

  /** @param rows Orders at their supplier. @returns Them, with what they hold. */
  async #describe<
    Row extends { id: string; order_id: string; fulfilment_id: string; handoff_status: string },
  >(rows: readonly Row[]) {
    const { db } = this.deps;
    const ids = anyOf(rows.map(({ id }) => id));
    const orderIds = anyOf(rows.map(({ order_id }) => order_id));
    const [lines, shipments, events, bought, addresses] = await Promise.all([
      db
        .selectFrom("supplier_order_line")
        .selectAll()
        .where("supplier_order_id", "=", ids)
        .execute(),
      db
        .selectFrom("shipment")
        .selectAll()
        .where("supplier_order_id", "=", ids)
        .orderBy("created_at")
        .execute(),
      db
        .selectFrom("fulfilment_event")
        .select(["id", "fulfilment_id", "stage", "source", "note", "recorded_by", "occurred_at"])
        .where("fulfilment_id", "=", anyOf(rows.map(({ fulfilment_id }) => fulfilment_id)))
        .orderBy("occurred_at")
        .execute(),
      db
        .selectFrom("order_line")
        .select(["id", "order_id", "title", "variant_title", "sku", "current_quantity as quantity"])
        .where("order_id", "=", orderIds)
        .where("kind", "=", physicalModule.name)
        .orderBy("position")
        .execute(),
      db
        .selectFrom("order_address")
        .selectAll()
        .where("order_id", "=", orderIds)
        .where("kind", "=", "SHIPPING")
        .execute(),
    ]);
    return rows.map(({ fulfilment_id, ...row }) => ({
      ...row,
      lines: lines.filter((line) => line.supplier_order_id === row.id),
      shipments: shipments.filter((parcel) => parcel.supplier_order_id === row.id),
      stage_events: events.filter((event) => event.fulfilment_id === fulfilment_id),
      items: bought
        .filter(({ order_id }) => order_id === row.order_id)
        .map(({ id, title, variant_title, sku, quantity }) => ({
          ...{ id, title: [title, variant_title].filter(Boolean).join(" – "), sku, quantity },
        })),
      recipient: ["IN_MANUAL_QUEUE", "BY_HAND"].includes(row.handoff_status)
        ? addresses.find(({ order_id }) => order_id === row.order_id)
        : undefined,
    }));
  }
}

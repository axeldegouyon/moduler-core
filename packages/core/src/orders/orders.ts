import type { PlacedOrder } from "@moduler/contracts/shop";
import { type Selectable, sql } from "kysely";
import type { PricedCart } from "../cart/index.js";
import { partsOf, type ShippedLine } from "../catalog/index.js";
import type { Address } from "../platform/address.js";
import { anyOf, type Db, json } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { SignedLinks } from "../platform/links.js";
import { placedEventId } from "./event-ids.js";
import type {
  OrderAddressTable,
  OrderLineTable,
  OrderShippingTable,
  OrderTable,
} from "./tables.js";

export type OrderRecord = Selectable<OrderTable>;
export type OrderLineRecord = Selectable<OrderLineTable>;
export type OrderAddressRecord = Selectable<OrderAddressTable>;
export type OrderShippingRecord = Selectable<OrderShippingTable>;

/** An order with what it holds. */
export interface WholeOrder extends OrderRecord {
  lines: OrderLineRecord[];
  shippings: OrderShippingRecord[];
  /** Where it goes. Null once the customer was erased. */
  recipient: OrderAddressRecord | null;
}

/** An order that has something to say after a while. */
export type PastOrder = Pick<OrderRecord, "id" | "number" | "email" | "customer_id" | "subject_id">;

/** An order to write down. */
export interface NewOrder {
  priced: PricedCart;
  customerId: string;
  email: string;
  locale: string;
  regionId: string;
  subjectId: string;
  userAgent: string | null;
  source: OrderRecord["source"];
  createdBy: string | null;
  shippingAddress: Address;
  /** Null: the same as the delivery. */
  billingAddress: Address | null;
}

/** The orders: what was bought, by whom and at which price. */
export class Orders {
  /** @param deps The database and the links. */
  constructor(private readonly deps: { db: Db; links: Pick<SignedLinks, "link"> }) {}

  /**
   * List the orders that were delivered between two moments. It is read from their steps, because
   * the events are deleted before most delays that are counted from a delivery.
   *
   * @param from The first moment.
   * @param to The last one.
   * @returns The orders. An operator may have moved one back since: it is not among them.
   */
  delivered(from: Date, to: Date): Promise<PastOrder[]> {
    return (
      this.deps.db
        .selectFrom("order")
        .select([
          "order.id",
          "order.number",
          "order.email",
          "order.customer_id",
          "order.subject_id",
        ])
        .where("order.status", "=", "OPEN")
        .where("order.id", "in", (query) =>
          query
            .selectFrom("fulfilment as part")
            .innerJoin("fulfilment_event as step", "step.fulfilment_id", "part.id")
            .select("part.order_id")
            .where("part.stage", "=", "DELIVERED")
            .where("step.stage", "=", "DELIVERED")
            .where("step.occurred_at", ">=", from)
            .where("step.occurred_at", "<=", to),
        )
        // The last part to arrive is the one that counts.
        .where(({ not, exists, selectFrom }) =>
          not(
            exists(
              selectFrom("fulfilment as part")
                .select("part.id")
                .whereRef("part.order_id", "=", "order.id")
                .where((part) =>
                  part.or([
                    part("part.stage", "is", null),
                    part("part.stage", "not in", ["DELIVERED", "CANCELLED"]),
                  ]),
                ),
            ),
          ),
        )
        .execute()
    );
  }

  /**
   * Write an order down, as it was priced.
   *
   * @param db The transaction.
   * @param input The order.
   * @returns It, with its lines.
   */
  async create(db: Db, input: NewOrder): Promise<WholeOrder> {
    const { priced } = input;
    const id = newId("order");
    const order = await db
      .insertInto("order")
      .values({
        ...{ id, source: input.source, customer_id: input.customerId, email: input.email },
        ...{ locale: input.locale, region_id: input.regionId, currency_code: priced.currency_code },
        ...{ subject_id: input.subjectId, user_agent: input.userAgent },
        ...{ item_total: priced.item_total, discount_total: priced.discount_total },
        ...{ shipping_total: priced.shipping_total, tax_total: priced.tax_total },
        total: priced.total,
        created_by: input.createdBy,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    const lines = await db
      .insertInto("order_line")
      .values(
        priced.lines.map((line, position) => ({
          ...{ id: newId("line"), order_id: id, position },
          ...{ product_id: line.product_id, variant_id: line.variant_id, title: line.title },
          ...{ variant_title: line.variant_title, sku: line.sku, image_url: line.image_url },
          ...{ kind: line.kind, components: json(line.components) },
          ...{ quantity: line.quantity, current_quantity: line.quantity },
          ...{ choices: json(line.choices), unit_price: line.unit_price },
          ...{ discount_total: line.discount_total, vat_rate: line.vat_rate },
          ...{ tax_total: line.tax_total, total: line.total },
        })),
      )
      .returningAll()
      .execute();
    const addresses = [
      { ...columnsOf(input.shippingAddress), order_id: id, kind: "SHIPPING" as const },
      ...(input.billingAddress
        ? [{ ...columnsOf(input.billingAddress), order_id: id, kind: "BILLING" as const }]
        : []),
    ];
    const [recipient] = await db
      .insertInto("order_address")
      .values(addresses)
      .returningAll()
      .execute();
    const { shipping, discounts } = priced;
    const shippings = shipping
      ? await db
          .insertInto("order_shipping")
          .values({
            ...{ id: newId("ship"), order_id: id, shipping_method_id: shipping.quote.methodId },
            ...{ method_code: shipping.quote.methodCode, name: shipping.quote.name },
            ...{ amount: shipping.amount, discount_total: shipping.discount_total },
            ...{ vat_rate: shipping.vat_rate, tax_total: shipping.tax_total },
            ...{ total: shipping.total, cost: shipping.quote.cost },
            estimated_from: shipping.quote.estimate.from,
            estimated_to: shipping.quote.estimate.to,
          })
          .returningAll()
          .execute()
      : [];
    if (discounts.length > 0) {
      await db
        .insertInto("order_discount")
        .values(discounts.map((one) => ({ id: newId("disc"), order_id: id, ...one })))
        .execute();
    }
    lines.sort((a, b) => a.position - b.position);
    return { ...order, lines, shippings, recipient: recipient ?? null };
  }

  /** @param id An order. @param db A transaction, if there is one. @returns It, with what it holds. @throws {StoreError} If it does not exist. */
  async read(id: string, db: Db = this.deps.db): Promise<WholeOrder> {
    const order = await db.selectFrom("order").selectAll().where("id", "=", id).executeTakeFirst();
    if (!order) throw notFound("Unknown order");
    return this.#complete(db, order);
  }

  /**
   * Find the order that someone names.
   *
   * @param number Its number.
   * @param email The email that it was placed with.
   * @returns It, or null when both are not right.
   */
  async find(number: number, email: string): Promise<WholeOrder | null> {
    const { db } = this.deps;
    const order = await db
      .selectFrom("order")
      .selectAll()
      .where("number", "=", number)
      .where("email", "=", email.trim().toLowerCase())
      .executeTakeFirst();
    return order ? this.#complete(db, order) : null;
  }

  /**
   * Separate orders from what their customers browsed: each one gets an unknown visitor.
   *
   * @param db The transaction that erases someone.
   * @param ids Their orders.
   */
  async forgetVisits(db: Db, ids: readonly string[]): Promise<void> {
    await db
      .updateTable("order")
      .set({ subject_id: sql`gen_random_uuid()::text`, user_agent: null })
      .where("id", "=", anyOf(ids))
      .execute();
  }

  /** @param db The transaction. @param id An order, which nobody else changes until the end. @returns It. */
  async lock(db: Db, id: string): Promise<OrderRecord> {
    const order = await db
      .selectFrom("order")
      .selectAll()
      .where("id", "=", id)
      .forUpdate()
      .executeTakeFirst();
    if (!order) throw notFound("Unknown order");
    return order;
  }

  /** @param db The transaction. @param id The order. @param by Who cancels it. Its lines hold nothing any more. */
  async cancel(db: Db, id: string, by: string | null): Promise<void> {
    const now = new Date();
    await db
      .updateTable("order")
      .set({ status: "CANCELLED", cancelled_at: now, cancelled_by: by, updated_at: now })
      .where("id", "=", id)
      .execute();
    await this.take(db, id, null);
  }

  /**
   * Take units away from the lines of an order.
   *
   * @param db The transaction.
   * @param id The order.
   * @param units How many, by line; null for all that is left.
   */
  async take(db: Db, id: string, units: ReadonlyMap<string, number> | null): Promise<void> {
    if (!units) {
      await db
        .updateTable("order_line")
        .set({ current_quantity: 0 })
        .where("order_id", "=", id)
        .execute();
      return;
    }
    for (const [lineId, quantity] of units) {
      await db
        .updateTable("order_line")
        .set({ current_quantity: sql`greatest(current_quantity - ${quantity}, 0)` })
        .where("id", "=", lineId)
        .where("order_id", "=", id)
        .execute();
    }
    await db.updateTable("order").set({ updated_at: new Date() }).where("id", "=", id).execute();
  }

  /** @param order An order that was just placed. @returns What the page that thanks the customer shows. */
  thank(order: WholeOrder, cartId: string): PlacedOrder {
    return {
      id: order.id,
      order_number: order.number,
      total: order.total,
      currency_code: order.currency_code,
      items: order.lines.map(({ product_id, quantity }) => ({
        product_id: product_id ?? "",
        quantity,
      })),
      event_id: placedEventId(cartId),
      status_url: this.deps.links.link(order.locale, "order-status", "order-status", order.id),
    };
  }

  /** @param db The database. @param order An order. @returns It, with what it holds. */
  async #complete(db: Db, order: OrderRecord): Promise<WholeOrder> {
    const [lines, shippings, recipient] = await Promise.all([
      db
        .selectFrom("order_line")
        .selectAll()
        .where("order_id", "=", order.id)
        .orderBy("position")
        .execute(),
      db.selectFrom("order_shipping").selectAll().where("order_id", "=", order.id).execute(),
      db
        .selectFrom("order_address")
        .selectAll()
        .where("order_id", "=", order.id)
        .where("kind", "=", "SHIPPING")
        .executeTakeFirst(),
    ]);
    return { ...order, lines, shippings, recipient: recipient ?? null };
  }
}

/** @param order An order. @returns What it takes from the shelves, without what was taken off it. */
export function stockOf(order: Pick<WholeOrder, "lines">) {
  return partsOf(
    order.lines.flatMap((line): ShippedLine[] =>
      line.current_quantity > 0 ? [{ ...line, quantity: line.current_quantity }] : [],
    ),
  );
}

/** @param order An order. @returns What its lines cost without the VAT: what they are worth to the store. */
export function netTotalOf(order: Pick<WholeOrder, "lines">): number {
  return order.lines.reduce((sum, { total, tax_total }) => sum + total - tax_total, 0);
}

/** @param address An address. @returns The columns that hold it. */
function columnsOf(address: Address) {
  return {
    first_name: address.first_name,
    last_name: address.last_name,
    company: address.company ?? null,
    address_1: address.address_1,
    address_2: address.address_2 ?? null,
    postal_code: address.postal_code,
    city: address.city,
    province: address.province ?? null,
    country_code: address.country_code,
    phone: address.phone ?? null,
  };
}

/** @param db The database. @param ids Some orders. @returns Their numbers, by id. */
export async function readNumbers(db: Db, ids: readonly string[]): Promise<Map<string, number>> {
  const rows = await db
    .selectFrom("order")
    .select(["id", "number"])
    .where("id", "=", anyOf(ids))
    .execute();
  return new Map(rows.map(({ id, number }) => [id, number]));
}

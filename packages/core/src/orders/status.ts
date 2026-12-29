import {
  FULFILMENT_STAGES,
  type EmailAttachment,
  type FulfilmentStage,
  type StoreConfig,
} from "@moduler/config";
import type { OrderStatus } from "@moduler/config/shop";
import type { Invoices } from "../invoices/index.js";
import type { Db } from "../platform/database.js";
import type { SignedLinks } from "../platform/links.js";
import type { Orders, WholeOrder } from "./orders.js";
import { isWithdrawalOpen } from "./withdrawal-period.js";

const TIMELINE = ["RECEIVED", "PREPARING", "SHIPPED", "DELIVERED"] as const;
/** The form is opened right after the page of the order. */
const WITHDRAWAL_TOKEN_DAYS = 1;

/** Where an order is, with the date of each step. */
export interface Progress {
  stage: FulfilmentStage | null;
  reached: ReadonlyMap<FulfilmentStage, Date>;
  deliveredAt: Date | null;
}

interface Dependencies {
  db: Db;
  orders: Pick<Orders, "read" | "find">;
  links: Pick<SignedLinks, "verify" | "sign">;
  invoices: Pick<Invoices, "ofOrder" | "file">;
  config: Pick<StoreConfig, "returns" | "identity">;
}

/** Tells the customers where their orders are. */
export class OrderStatusPage {
  /** @param deps The orders, the links and the documents. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Show an order to who has its link.
   *
   * @param token What the link holds.
   * @returns The order with its documents, or null when the link is not valid.
   */
  async byToken(token: string): Promise<OrderStatus | null> {
    const id = this.deps.links.verify("order-status", token);
    if (!id) return null;
    const [order, documents] = await Promise.all([
      this.deps.orders.read(id),
      this.deps.invoices.ofOrder(id),
    ]);
    return {
      ...(await this.#describe(order)),
      documents: documents.map(({ number, type, issued_on }) => ({ number, type, issued_on })),
    };
  }

  /**
   * Show an order to who knows its number and its email. Its documents hold an address: they need
   * the link.
   *
   * @param number The number.
   * @param email The email.
   * @returns The order, or null.
   */
  async byNumber(number: number, email: string): Promise<OrderStatus | null> {
    const order = await this.deps.orders.find(number, email);
    return order && this.#describe(order);
  }

  /** @param token The link of an order. @param number The number of one of its documents. @returns The document, or null. */
  async document(token: string, number: string): Promise<EmailAttachment | null> {
    const { links, invoices } = this.deps;
    const id = links.verify("order-status", token);
    const documents = id ? await invoices.ofOrder(id) : [];
    const document = documents.find((one) => one.number === number);
    return document ? invoices.file(document) : null;
  }

  /** @param orderId An order. @param db A transaction, if there is one. @returns Where it is. */
  async progress(orderId: string, db: Db = this.deps.db): Promise<Progress> {
    const events = await db
      .selectFrom("supplier_order")
      .leftJoin("order_stage_event as event", "event.supplier_order_id", "supplier_order.id")
      .select(["supplier_order.stage", "event.stage as reached", "event.occurred_at"])
      .where("supplier_order.order_id", "=", orderId)
      .orderBy("event.occurred_at")
      .execute();
    const stage = events[0]?.stage ?? null;
    // An operator may have moved the order back: what it had reached after that does not count.
    const rank = (one: FulfilmentStage) => FULFILMENT_STAGES.indexOf(one);
    const reached = new Map(
      events.flatMap((event) =>
        stage && event.reached && event.occurred_at && rank(event.reached) <= rank(stage)
          ? [[event.reached, event.occurred_at] as const]
          : [],
      ),
    );
    return { stage, reached, deliveredAt: reached.get("DELIVERED") ?? null };
  }

  /** @param order An order. @param progress Where it is. @returns Whether its customer can still withdraw. */
  canWithdraw(order: Pick<WholeOrder, "status">, { stage, deliveredAt }: Progress): boolean {
    const { returns, identity } = this.deps.config;
    return (
      order.status !== "CANCELLED" &&
      stage !== "CANCELLED" &&
      isWithdrawalOpen(deliveredAt, returns.windowDays, identity.timeZone, new Date())
    );
  }

  /** @param order An order. @returns What its page shows. */
  async #describe(order: WholeOrder): Promise<OrderStatus> {
    const { db, links } = this.deps;
    const [progress, atSupplier, trackings] = await Promise.all([
      this.progress(order.id),
      db
        .selectFrom("supplier_order")
        .select(["estimated_delivery_from as from", "estimated_delivery_to as to"])
        .select("planned_delivery_at")
        .where("order_id", "=", order.id)
        .executeTakeFirst(),
      readTrackings(db, order.id),
    ]);
    const { stage, reached } = progress;
    return {
      order_number: order.number,
      placed_at: order.created_at.toISOString(),
      first_name: order.recipient?.first_name ?? "",
      city: order.recipient?.city ?? "",
      stage: order.status === "CANCELLED" ? "CANCELLED" : stage,
      steps: TIMELINE.map((step) => ({
        stage: step,
        reached_at: reached.get(step)?.toISOString() ?? null,
      })),
      estimated_from: atSupplier?.from ?? null,
      estimated_to: atSupplier?.to ?? null,
      planned_delivery_at: atSupplier?.planned_delivery_at?.toISOString() ?? null,
      trackings,
      items: order.lines.map(({ id, title, quantity, product_id }) => ({
        ...{ id, title, quantity, product_id: product_id ?? "" },
      })),
      withdrawal: {
        open: this.canWithdraw(order, progress),
        token: links.sign("withdrawal", order.id, WITHDRAWAL_TOKEN_DAYS),
      },
    };
  }
}

/** @param db The database. @param orderId An order. @returns How to follow its parcels. */
export function readTrackings(
  db: Db,
  orderId: string,
): Promise<{ carrier: string; number: string; url: string | null }[]> {
  return db
    .selectFrom("shipment")
    .innerJoin("supplier_order", "supplier_order.id", "shipment.supplier_order_id")
    .select(["shipment.carrier", "shipment.tracking_number as number"])
    .select("shipment.tracking_url as url")
    .where("supplier_order.order_id", "=", orderId)
    .orderBy("shipment.created_at")
    .execute();
}

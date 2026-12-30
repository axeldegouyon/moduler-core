import type { EmailAttachment } from "@moduler/contracts";
import type { OrderStatus } from "@moduler/contracts/shop";
import type { Invoices } from "../invoices/index.js";
import type { Db } from "../platform/database.js";
import type { SignedLinks } from "../platform/links.js";
import type { Kinds } from "../kernel/index.js";
import type { Fulfilments } from "./fulfilments.js";
import type { Orders, WholeOrder } from "./orders.js";

const TIMELINE = ["RECEIVED", "PREPARING", "SHIPPED", "DELIVERED"] as const;
/** The form is opened right after the page of the order. */
const WITHDRAWAL_TOKEN_DAYS = 1;

interface Dependencies {
  db: Db;
  orders: Pick<Orders, "read" | "find">;
  links: Pick<SignedLinks, "verify" | "sign">;
  invoices: Pick<Invoices, "ofOrder" | "file">;
  fulfilments: Pick<Fulfilments, "of" | "progress" | "withdrawable">;
  kinds: Pick<Kinds, "parcels">;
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

  /** @param order An order. @returns What its page shows. */
  async #describe(order: WholeOrder): Promise<OrderStatus> {
    const { db, links, fulfilments, kinds } = this.deps;
    const [parts, delivery] = await Promise.all([
      fulfilments.of(order.id),
      kinds.parcels(db, order),
    ]);
    const { stage, reached } = fulfilments.progress(parts);
    const [shipping] = order.shippings;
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
      estimated_from: shipping?.estimated_from ?? null,
      estimated_to: shipping?.estimated_to ?? null,
      planned_delivery_at: delivery.plannedAt?.toISOString() ?? null,
      trackings: delivery.parcels,
      items: order.lines.map(({ id, title, quantity, product_id }) => ({
        ...{ id, title, quantity, product_id: product_id ?? "" },
      })),
      withdrawal: {
        open: fulfilments.withdrawable(order, parts).length > 0,
        token: links.sign("withdrawal", order.id, WITHDRAWAL_TOKEN_DAYS),
      },
    };
  }
}

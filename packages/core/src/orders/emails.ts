import type {
  DeliveryResult,
  EmailAttachment,
  EmailTemplate,
  EventSink,
  OutboundEvent,
  StoreConfig,
} from "@moduler/config";
import type { Emails } from "../emails/index.js";
import type { Invoices } from "../invoices/index.js";
import type { Db } from "../platform/database.js";
import type { SignedLinks } from "../platform/links.js";
import { moneyText } from "../platform/money.js";
import type { Orders } from "./orders.js";
import { readTrackings } from "./status.js";

const STAGE_TEMPLATES: Readonly<Record<string, EmailTemplate>> = {
  PREPARING: "order_preparing",
  SHIPPED: "order_shipped",
  DELIVERED: "order_delivered",
  CANCELLED: "order_cancelled",
};

interface Dependencies {
  db: Db;
  emails: Pick<Emails, "send">;
  orders: Pick<Orders, "read">;
  links: Pick<SignedLinks, "link">;
  config: Pick<StoreConfig, "identity">;
}

/** Writes to the customers when their order moves on. They need no consent: it is their contract. */
export class OrderEmails implements EventSink {
  readonly purpose = null;
  readonly events = [
    "order.placed",
    "order.stage_changed",
    "order.refunded",
    "order.withdrawn",
  ] as const;

  /** @param deps The orders, the links and the emails. */
  constructor(private readonly deps: Dependencies) {}

  /** @inheritdoc */
  async send(event: OutboundEvent): Promise<DeliveryResult> {
    const { db, emails, orders, links, config } = this.deps;
    const template = templateFor(event);
    if (!template) return { status: "SENT" };
    const { refund_id, value, withdrawal_id } = event.properties as {
      refund_id?: string;
      value?: number;
      withdrawal_id?: string;
    };
    const order = await orders.read(event.properties.order_id as string);
    if (!order.email || !order.recipient) return { status: "SKIPPED_NO_EMAIL" };
    const { locale, currency_code: currency } = order;
    const [trackings, atSupplier, withdrawal] = await Promise.all([
      readTrackings(db, order.id),
      db
        .selectFrom("supplier_order")
        .select(["estimated_delivery_from as from", "estimated_delivery_to as to"])
        .where("order_id", "=", order.id)
        .executeTakeFirst(),
      withdrawal_id ? this.#withdrawal(withdrawal_id) : {},
    ]);
    await emails.send(db, {
      template,
      to: order.email,
      locale,
      idempotencyKey: `${event.eventId}:${template}`,
      data: {
        store_name: config.identity.name,
        order_number: order.number,
        first_name: order.recipient.first_name,
        items: order.lines.map(({ title, quantity, unit_price }) => ({
          ...{ title, quantity, unit_price },
        })),
        total: order.total,
        total_text: moneyText(order.total, currency, locale),
        currency,
        status_url: links.link(locale, "order-status", "order-status", order.id),
        withdrawal_url: links.link(locale, "withdrawal", "withdrawal", order.id),
        ...{ trackings, estimated_from: atSupplier?.from, estimated_to: atSupplier?.to },
        ...(value !== undefined &&
          refund_id && { refunded: value, refunded_text: moneyText(value, currency, locale) }),
        ...withdrawal,
        ...documentOf(event, order.id, refund_id),
      },
    });
    if (withdrawal_id) {
      await db
        .updateTable("withdrawal_statement")
        .set({ acknowledged_at: new Date() })
        .where("id", "=", withdrawal_id)
        .execute();
    }
    return { status: "SENT" };
  }

  /** @param id The statement of a customer. @returns What the email that acknowledges it repeats. */
  async #withdrawal(id: string): Promise<Record<string, unknown>> {
    const { db } = this.deps;
    const [statement, items] = await Promise.all([
      db
        .selectFrom("withdrawal_statement as statement")
        .leftJoin("return", "return.withdrawal_statement_id", "statement.id")
        .select(["statement.customer_name", "statement.submitted_at", "return.instructions"])
        .where("statement.id", "=", id)
        .executeTakeFirstOrThrow(),
      db
        .selectFrom("withdrawal_statement_line as line")
        .innerJoin("order_line", "order_line.id", "line.order_line_id")
        .select(["order_line.title", "line.quantity"])
        .where("line.withdrawal_statement_id", "=", id)
        .orderBy("order_line.position")
        .execute(),
    ]);
    return {
      return_instructions: statement.instructions || null,
      withdrawn_by: statement.customer_name,
      withdrawn_at: statement.submitted_at,
      withdrawn_items: items,
    };
  }
}

/** After this long, a customer hears of their order even without its document. */
const DOCUMENT_WAIT_MS = 3_600_000;

/**
 * Draw the document that goes with an email. It is drawn when the email leaves, so that a problem
 * with an invoice only delays the email.
 *
 * @param invoices Writes the documents.
 * @param data What the email shows, with the document that it asks for.
 * @returns The file, if there is one.
 */
export async function documentsFor(
  invoices: Pick<Invoices, "settle" | "file">,
  data: Readonly<Record<string, unknown>>,
): Promise<EmailAttachment[]> {
  const { document } = data as { document?: { order_id: string; source: string; at: string } };
  if (!document) return [];
  try {
    const issued = await invoices.settle(document.order_id);
    const found = issued.find(({ source }) => source === document.source);
    if (found) return [await invoices.file(found)];
  } catch (error) {
    if (Date.now() - Date.parse(document.at) < DOCUMENT_WAIT_MS) throw error;
  }
  return [];
}

/** @param event What happened. @param orderId The order. @param refundId The refund, if it is one. @returns The document that its email asks for. */
function documentOf({ name, occurredAt }: OutboundEvent, orderId: string, refundId?: string) {
  if (name !== "order.placed" && name !== "order.refunded") return {};
  const source = refundId ? `refund:${refundId}` : `order:${orderId}`;
  return { document: { order_id: orderId, source, at: occurredAt.toISOString() } };
}

/** @param event What happened. @returns The email that tells it; null when none does. */
function templateFor(event: OutboundEvent): EmailTemplate | null {
  switch (event.name) {
    case "order.placed":
      return "order_placed";
    case "order.stage_changed":
      return STAGE_TEMPLATES[event.properties.stage as string] ?? null;
    case "order.refunded":
      return "order_refunded";
    case "order.withdrawn":
      return "withdrawal_acknowledged";
    default:
      return null;
  }
}

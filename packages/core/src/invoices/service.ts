import { roundMoney, type StoreConfig } from "@moduler/contracts";
import type { Address } from "../platform/address.js";
import { sql } from "kysely";
import type { Changes } from "../platform/changes.js";
import { anywhere, type Db } from "../platform/database.js";
import { dayIn } from "../platform/day.js";
import { notAllowed } from "../platform/errors.js";
import type { InvoiceItem, InvoiceParty, InvoiceRecord } from "./content.js";
import {
  type InvoiceInput,
  issueCreditNote,
  issueInvoice,
  readInvoices,
  type VatTotal,
  vatTotals,
} from "./ledger.js";
import { renderInvoicePdf } from "./pdf.js";

interface Dependencies {
  db: Db;
  changes: Changes;
  config: Pick<StoreConfig, "identity" | "invoices">;
}

/** Which documents the admin lists. */
export interface InvoiceSearch {
  q?: string;
  order_id?: string;
  type?: InvoiceRecord["type"];
  /** The first day and the last one. */
  from?: string;
  to?: string;
  limit: number;
  offset: number;
}

/** Issues the invoices and the credit notes of the orders. */
export class Invoices {
  /** @param deps The database, and who sells. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Issue what an order still needs: its invoice, and a credit note for each refund and for a
   * cancellation. It can be asked any number of times.
   *
   * @param orderId The order.
   * @returns Its documents, oldest first.
   */
  async settle(orderId: string): Promise<InvoiceRecord[]> {
    const { db, changes, config } = this.deps;
    const { timeZone } = config.identity;
    const [order, refunds, issued] = await Promise.all([
      db.selectFrom("order").select("status").where("id", "=", orderId).executeTakeFirst(),
      db
        .selectFrom("refund")
        .select(["id", "amount"])
        .where("order_id", "=", orderId)
        .where("status", "=", "DONE")
        .orderBy("created_at")
        .execute(),
      readInvoices(db, { orderId }),
    ]);
    if (!order) return [];
    // An order that was cancelled before it was paid never needs an invoice.
    if (order.status === "CANCELLED" && issued.length === 0 && refunds.length === 0) return [];
    const sources = new Set(issued.map(({ source }) => source));
    const owed = refunds.filter(({ id }) => !sources.has(`refund:${id}`));
    const cancelled = `cancellation:${orderId}`;
    const isToCancel =
      order.status === "CANCELLED" && !sources.has(cancelled) && !(await this.#isOwed(orderId));
    if (issued.length > 0 && owed.length === 0 && !isToCancel) return issued;
    await changes.run(async (transaction) => {
      if (issued.length === 0) {
        await issueInvoice(transaction, await this.#describe(transaction, orderId), timeZone);
      }
      for (const { id, amount } of owed) {
        const source = `refund:${id}`;
        await issueCreditNote(transaction, { orderId, source, reason: "REFUND", amount }, timeZone);
      }
      // What was not refunded was never paid: the rest of the invoice is credited too.
      if (isToCancel) {
        const credit = { orderId, source: cancelled, reason: "CANCELLATION" as const };
        await issueCreditNote(transaction, credit, timeZone);
      }
    });
    return readInvoices(db, { orderId });
  }

  /**
   * Write a credit note that no refund asks for, such as a gesture paid in another way.
   *
   * @param input The order, the amount with VAT, the reason, a key that makes a second click
   *   harmless, and the operator.
   * @returns The credit note.
   * @throws {StoreError} If the order has no invoice, or if less is left to credit.
   */
  async correct(input: {
    orderId: string;
    amount: number;
    comment: string;
    key: string;
    operatorId: string;
  }): Promise<InvoiceRecord> {
    const note = await this.deps.changes.run((db) =>
      issueCreditNote(
        db,
        {
          orderId: input.orderId,
          source: `correction:${input.key}`,
          reason: "CORRECTION",
          amount: input.amount,
          comment: input.comment,
          issuedBy: input.operatorId,
        },
        this.deps.config.identity.timeZone,
      ),
    );
    if (!note) throw notAllowed("The order has no invoice to correct");
    return note;
  }

  /** @param orderId An order. @returns Its documents, oldest first. */
  ofOrder(orderId: string): Promise<InvoiceRecord[]> {
    return readInvoices(this.deps.db, { orderId });
  }

  /** @param id A document. @returns It, or null. */
  async read(id: string): Promise<InvoiceRecord | null> {
    const [invoice] = await readInvoices(this.deps.db, { id });
    return invoice ?? null;
  }

  /** @param from The first day. @param to The last day. @returns The VAT of the period. */
  vatTotals(from: string, to: string): Promise<VatTotal[]> {
    return vatTotals(this.deps.db, from, to);
  }

  /** @param invoice A document. @returns Its PDF, as a file. */
  async file(invoice: InvoiceRecord) {
    const pdf = await renderInvoicePdf(invoice);
    return {
      filename: `${invoice.number}.pdf`,
      contentType: "application/pdf",
      content: pdf.toString("base64"),
    };
  }

  /** @param orderId A cancelled order. @returns Whether money still goes back: each refund has its own credit note. */
  async #isOwed(orderId: string): Promise<boolean> {
    const { db } = this.deps;
    const [payment, refund] = await Promise.all([
      db
        .selectFrom("payment")
        .select("id")
        .where("order_id", "=", orderId)
        .where("status", "=", "PAID")
        .whereRef("refunded", "<", "amount")
        .limit(1)
        .executeTakeFirst(),
      db
        .selectFrom("refund")
        .select("id")
        .where("order_id", "=", orderId)
        .where("status", "=", "PENDING")
        .limit(1)
        .executeTakeFirst(),
    ]);
    return Boolean(payment ?? refund);
  }

  /** @param db A transaction. @param orderId An order. @returns What its invoice says. */
  async #describe(db: Db, orderId: string): Promise<InvoiceInput> {
    const { config } = this.deps;
    const order = await db
      .selectFrom("order")
      .selectAll()
      .where("id", "=", orderId)
      .executeTakeFirstOrThrow();
    const [lines, shipping, addresses] = [
      await db
        .selectFrom("order_line")
        .selectAll()
        .where("order_id", "=", orderId)
        .orderBy("position")
        .execute(),
      await db.selectFrom("order_shipping").selectAll().where("order_id", "=", orderId).execute(),
      await db.selectFrom("order_address").selectAll().where("order_id", "=", orderId).execute(),
    ];
    const currency = order.currency_code;
    const items: InvoiceItem[] = [
      ...lines.map(({ title, variant_title, ...line }) => ({
        title: variant_title && variant_title !== title ? `${title} (${variant_title})` : title,
        quantity: line.quantity,
        rate: line.vat_rate,
        gross: line.total,
        discount: line.discount_total,
      })),
      ...shipping
        .filter(({ total }) => total > 0)
        .map((method) => ({
          title: method.name,
          isShipping: true,
          quantity: 1,
          rate: method.vat_rate,
          gross: method.total,
          discount: method.discount_total,
        })),
    ];
    const billed = roundMoney(
      items.reduce((sum, { gross }) => sum + gross, 0),
      currency,
    );
    if (billed !== order.total) {
      throw new Error(`The lines of order ${order.number} do not add up to its total`);
    }
    const { locale } = order;
    const addressOf = (kind: "SHIPPING" | "BILLING") => addresses.find((one) => one.kind === kind);
    const [shippedTo, billedTo] = [addressOf("SHIPPING"), addressOf("BILLING")];
    const delivery = shippedTo && toParty(shippedTo, locale);
    const buyer = (billedTo && toParty(billedTo, locale)) ?? delivery;
    const isElsewhere = delivery && JSON.stringify(delivery) !== JSON.stringify(buyer);
    const { name, legalEntity } = config.identity;
    return {
      orderId,
      currencyCode: currency,
      countryCode: (
        shippedTo?.country_code ??
        billedTo?.country_code ??
        legalEntity.country
      ).toLowerCase(),
      content: {
        locale,
        orderNumber: order.number,
        orderedOn: dayIn(config.identity.timeZone, order.created_at),
        storeName: name,
        seller: {
          name: legalEntity.name,
          address: [legalEntity.address],
          email: config.identity.supportEmail,
          registrationNumber: legalEntity.registrationNumber,
          vatNumber: legalEntity.vatNumber,
        },
        buyer: { ...(buyer ?? { name: "", address: [] }), email: order.email },
        ...(isElsewhere && { deliveredTo: delivery }),
        items,
        notes: config.invoices.notes,
      },
    };
  }

  /** @param search Which ones. @returns The documents, the last one first, and how many match. */
  async list(search: InvoiceSearch): Promise<{ invoices: InvoiceRecord[]; count: number }> {
    const { db } = this.deps;
    const { q, order_id, type, from, to, limit, offset } = search;
    const number = q && /^#?\d{1,15}$/.test(q) ? Number(q.replace("#", "")) : null;
    const found = db
      .selectFrom("invoice")
      .$if(Boolean(order_id), (query) => query.where("order_id", "=", order_id!))
      .$if(Boolean(type), (query) => query.where("type", "=", type!))
      .$if(Boolean(from), (query) => query.where("issued_on", ">=", from!))
      .$if(Boolean(to), (query) => query.where("issued_on", "<=", to!))
      .$if(Boolean(q), (query) =>
        query.where((row) =>
          row.or([
            row("number", "ilike", anywhere(q!)),
            row(sql<string>`content -> 'buyer' ->> 'name'`, "ilike", anywhere(q!)),
            ...(number === null
              ? []
              : [
                  row(
                    "order_id",
                    "in",
                    row.selectFrom("order").select("id").where("number", "=", number),
                  ),
                ]),
          ]),
        ),
      );
    const [page, { count }] = await Promise.all([
      found
        .select("id")
        .orderBy("created_at", "desc")
        .orderBy("sequence", "desc")
        .limit(limit)
        .offset(offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    const invoices = await readInvoices(db, { ids: page.map(({ id }) => id) });
    return { invoices: invoices.reverse(), count };
  }
}

/** @param address An address. @param locale The language of the document. @returns Who it names. */
function toParty(address: Address, locale: string): InvoiceParty {
  const person = [address.first_name, address.last_name].filter(Boolean).join(" ");
  const country = address.country_code.toUpperCase();
  return {
    name: address.company || person,
    address: [
      address.company ? person : null,
      address.address_1,
      address.address_2,
      [address.postal_code, address.city].filter(Boolean).join(" "),
      address.province,
      new Intl.DisplayNames(locale, { type: "region" }).of(country),
    ].filter((line): line is string => Boolean(line)),
  };
}

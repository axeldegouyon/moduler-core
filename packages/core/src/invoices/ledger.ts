import { roundMoney } from "@moduler/contracts";
import { sql } from "kysely";
import { anyOf, type Db, json, lockKey } from "../platform/database.js";
import { dayIn } from "../platform/day.js";
import { notAllowed } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { InvoiceContent, InvoiceRecord } from "./content.js";
import { remainingVat, spreadCredit, type VatAmounts, vatByRate } from "../platform/vat.js";

/** What is billed for an order. */
export interface InvoiceInput {
  orderId: string;
  currencyCode: string;
  countryCode: string;
  content: InvoiceContent;
}

/** What is given back. */
interface CreditInput {
  orderId: string;
  /** What asks for it, such as `refund:ref_1`. One credit note is issued for each. */
  source: string;
  reason: "REFUND" | "CANCELLATION" | "CORRECTION";
  /** With VAT; everything that is left when it is missing. */
  amount?: number;
  comment?: string;
  issuedBy?: string;
}

/** The VAT of a period, for one country, currency and rate. */
export interface VatTotal {
  country_code: string;
  rate: number;
  currency_code: string;
  invoiced_net: number;
  invoiced_vat: number;
  credited_net: number;
  credited_vat: number;
}

/** Credit notes have a series of their own, which the law allows and accountants expect. */
const PREFIX: Readonly<Record<InvoiceRecord["type"], string>> = { INVOICE: "", CREDIT_NOTE: "CN-" };

/**
 * Read invoices and credit notes, oldest first.
 *
 * @param db The database.
 * @param where Those of an order, or the one of a source.
 * @returns The documents, with their amounts.
 */
export async function readInvoices(
  db: Db,
  where: { orderId?: string; source?: string; id?: string; ids?: readonly string[] },
): Promise<InvoiceRecord[]> {
  return db
    .selectFrom("invoice as i")
    .select([
      "i.id",
      "i.type",
      "i.number",
      "i.issued_on",
      "i.order_id",
      "i.source",
      "i.reason",
      "i.corrected_id",
      "i.currency_code",
      "i.country_code",
      "i.total",
      "i.content",
      "i.issued_by",
      "i.created_at",
    ])
    .select(
      sql<
        VatAmounts[]
      >`(select coalesce(json_agg(json_build_object('rate', v.rate, 'net', v.net_amount,
        'vat', v.vat_amount) order by v.rate), '[]') from invoice_vat_line v where v.invoice_id = i.id)`.as(
        "vat",
      ),
    )
    .$if(where.orderId !== undefined, (query) => query.where("i.order_id", "=", where.orderId!))
    .$if(where.source !== undefined, (query) => query.where("i.source", "=", where.source!))
    .$if(where.id !== undefined, (query) => query.where("i.id", "=", where.id!))
    .$if(where.ids !== undefined, (query) => query.where("i.id", "=", anyOf(where.ids!)))
    .orderBy("i.created_at")
    .orderBy("i.sequence")
    .execute();
}

/**
 * Issue the invoice of an order, once.
 *
 * @param db A transaction.
 * @param input What it says.
 * @param timeZone The one of the store, for its date.
 * @returns The invoice, the first one if there is one already.
 */
export async function issueInvoice(
  db: Db,
  input: InvoiceInput,
  timeZone: string,
): Promise<InvoiceRecord> {
  await lockKey(db, `invoices:${input.orderId}`);
  const source = `order:${input.orderId}`;
  const [issued] = await readInvoices(db, { source });
  if (issued) return issued;
  return write(
    db,
    {
      ...input,
      type: "INVOICE",
      source,
      reason: "ORDER",
      vat: vatByRate(input.content.items, input.currencyCode),
    },
    timeZone,
  );
}

/**
 * Issue a credit note, once for each source. Its VAT is spread over the rates of the invoice.
 *
 * @param db A transaction.
 * @param input What is given back.
 * @param timeZone The one of the store, for its date.
 * @returns The credit note; null when the order has no invoice, or when nothing is left to credit.
 * @throws {StoreError} If an operator credits more than what is left.
 */
export async function issueCreditNote(
  db: Db,
  input: CreditInput,
  timeZone: string,
): Promise<InvoiceRecord | null> {
  await lockKey(db, `invoices:${input.orderId}`);
  const documents = await readInvoices(db, { orderId: input.orderId });
  const issued = documents.find(({ source }) => source === input.source);
  if (issued) return issued;
  const invoice = documents.find(({ type }) => type === "INVOICE");
  if (!invoice) return null;
  const currency = invoice.currency_code;
  const credited = documents.flatMap(({ type, vat }) => (type === "CREDIT_NOTE" ? vat : []));
  const remaining = remainingVat(invoice.vat, credited, currency);
  const left = roundMoney(
    remaining.reduce((sum, { net, vat }) => sum + net + vat, 0),
    currency,
  );
  // A refund has already happened, so it is credited as far as the invoice goes.
  if (input.reason === "CORRECTION" && (input.amount ?? 0) > left) {
    throw notAllowed(`Only ${left} ${currency.toUpperCase()} of the invoice can still be credited`);
  }
  const vat = spreadCredit(input.amount ?? left, remaining, currency);
  if (vat.length === 0) return null;
  return write(
    db,
    {
      orderId: input.orderId,
      type: "CREDIT_NOTE",
      source: input.source,
      reason: input.reason,
      correctedId: invoice.id,
      issuedBy: input.issuedBy,
      currencyCode: currency,
      countryCode: invoice.country_code,
      vat,
      content: {
        ...invoice.content,
        items: [],
        corrects: { number: invoice.number, issuedOn: invoice.issued_on },
        ...(input.comment && { comment: input.comment }),
      },
    },
    timeZone,
  );
}

/**
 * Add up the VAT of a period.
 *
 * @param db The database.
 * @param from The first day.
 * @param to The last day.
 * @returns One row per country, currency and rate.
 */
export async function vatTotals(db: Db, from: string, to: string): Promise<VatTotal[]> {
  const { rows } = await sql<VatTotal>`
    select i.country_code, i.currency_code, v.rate,
      coalesce(sum(v.net_amount) filter (where i.type = 'INVOICE'), 0) as invoiced_net,
      coalesce(sum(v.vat_amount) filter (where i.type = 'INVOICE'), 0) as invoiced_vat,
      coalesce(sum(v.net_amount) filter (where i.type = 'CREDIT_NOTE'), 0) as credited_net,
      coalesce(sum(v.vat_amount) filter (where i.type = 'CREDIT_NOTE'), 0) as credited_vat
    from invoice i join invoice_vat_line v on v.invoice_id = i.id
    where i.issued_on between ${from} and ${to}
    group by i.country_code, i.currency_code, v.rate
    order by i.country_code, i.currency_code, v.rate`.execute(db);
  return rows;
}

/**
 * Write a document with the next number of its series. The number is taken in the same transaction,
 * so one that fails leaves no gap.
 *
 * @param db A transaction.
 * @param input What it says.
 * @param timeZone The one of the store.
 * @returns The document.
 */
async function write(
  db: Db,
  input: InvoiceInput & {
    type: InvoiceRecord["type"];
    source: string;
    reason: InvoiceRecord["reason"];
    correctedId?: string;
    issuedBy?: string;
    vat: VatAmounts[];
  },
  timeZone: string,
): Promise<InvoiceRecord> {
  const { type, vat } = input;
  await lockKey(db, `invoice-series:${type}`);
  // The day is read once the series is locked, so that the numbers follow the dates.
  const today = dayIn(timeZone, new Date());
  const last = await db
    .selectFrom("invoice")
    .select("issued_on")
    .where("type", "=", type)
    .orderBy("year", "desc")
    .orderBy("sequence", "desc")
    .limit(1)
    .executeTakeFirst();
  // The time zone of the store may change: a document is never dated before the one it follows.
  const issuedOn = last && last.issued_on > today ? last.issued_on : today;
  const year = Number(issuedOn.slice(0, 4));
  const { last_sequence: sequence } = await db
    .insertInto("invoice_series")
    .values({ type, year, last_sequence: 1 })
    .onConflict((conflict) =>
      conflict
        .columns(["type", "year"])
        .doUpdateSet({ last_sequence: sql`invoice_series.last_sequence + 1` }),
    )
    .returning("last_sequence")
    .executeTakeFirstOrThrow();
  const id = newId("inv");
  await db
    .insertInto("invoice")
    .values({
      id,
      type,
      year,
      sequence,
      number: `${PREFIX[type]}${year}-${String(sequence).padStart(6, "0")}`,
      issued_on: issuedOn,
      order_id: input.orderId,
      source: input.source,
      reason: input.reason,
      corrected_id: input.correctedId ?? null,
      currency_code: input.currencyCode,
      country_code: input.countryCode,
      total: roundMoney(
        vat.reduce((sum, line) => sum + line.net + line.vat, 0),
        input.currencyCode,
      ),
      content: json(input.content),
      issued_by: input.issuedBy ?? null,
    })
    .execute();
  if (vat.length > 0) {
    await db
      .insertInto("invoice_vat_line")
      .values(
        vat.map(({ rate, net, vat: amount }) => ({
          invoice_id: id,
          rate,
          net_amount: net,
          vat_amount: amount,
        })),
      )
      .execute();
  }
  const [written] = await readInvoices(db, { id });
  return written!;
}

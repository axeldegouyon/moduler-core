import { roundMoney } from "@moduler/contracts";
import { z } from "zod";
import {
  type App,
  idOf,
  idText,
  pageQuery,
  readBody,
  readQuery,
  sendCsv,
  sendPdf,
  shortText,
} from "../http.js";
import { addDays, dayIn } from "../platform/day.js";
import { notFound } from "../platform/errors.js";
import type { InvoiceRecord } from "./content.js";

const listSchema = pageQuery.extend({
  order_id: idText.optional(),
  type: z.enum(["INVOICE", "CREDIT_NOTE"]).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
const correctionSchema = z.strictObject({
  order_id: idText,
  amount: z.number().positive(),
  comment: shortText,
  /** The same for a second click. */
  key: idText,
});
const periodSchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    format: z.enum(["json", "csv"]).default("json"),
  })
  .refine(({ from, to }) => (from && to ? from <= to : !from && !to));

/** @param invoice A document. @returns What a list shows of it. */
function describe({ content, ...invoice }: InvoiceRecord) {
  const { id, type, number, issued_on, order_id, country_code, currency_code } = invoice;
  return {
    ...{ id, type, number, issued_on, order_id, country_code, currency_code },
    ...{ total: invoice.total, reason: invoice.reason },
    order_number: content.orderNumber,
    buyer: content.buyer.name,
  };
}

/** @param app Where the operators read and correct what was invoiced. */
export function invoiceAdminRoutes(app: App): void {
  app.get("/invoices", async (c) => {
    const { invoices, count } = await c.var.features.invoices.list(readQuery(c, listSchema));
    return c.json({ invoices: invoices.map(describe), count });
  });
  app.post("/invoices", async (c) => {
    const { order_id: orderId, ...correction } = await readBody(c, correctionSchema);
    const by = { orderId, operatorId: c.var.operator.id };
    const invoice = await c.var.features.invoices.correct({ ...correction, ...by });
    c.set("changes", [invoice.number]);
    return c.json({ invoice: describe(invoice) }, 201);
  });
  app.get("/invoices/:id", async (c) => {
    const { invoices } = c.var.features;
    const invoice = await invoices.read(idOf(c));
    if (!invoice) throw notFound("Unknown invoice");
    const { filename, content } = await invoices.file(invoice);
    return sendPdf(c, filename, Buffer.from(content, "base64"));
  });
  app.get("/vat", async (c) => {
    const { format, ...period } = readQuery(c, periodSchema);
    const { invoices, settlement, config } = c.var.features;
    // The last month that is over, by default.
    const thisMonth = dayIn(config.identity.timeZone, new Date()).slice(0, 7);
    const to = period.to ?? addDays(`${thisMonth}-01`, -1);
    const from = period.from ?? `${to.slice(0, 7)}-01`;
    // What was missed a minute ago must not be missing from a declaration.
    await settlement.followAll();
    const totals = (await invoices.vatTotals(from, to)).map((row) => ({
      ...row,
      net: roundMoney(row.invoiced_net - row.credited_net, row.currency_code),
      vat: roundMoney(row.invoiced_vat - row.credited_vat, row.currency_code),
    }));
    if (format === "json") return c.json({ from, to, totals });
    return sendCsv(c, `vat-${from}-${to}.csv`, totals);
  });
}

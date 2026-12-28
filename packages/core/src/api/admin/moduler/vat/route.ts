import { roundMoney } from "@moduler/config";
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { addDays, dayIn } from "../../../../lib/day";
import { parseInput, sendCsv } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";

const schema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    format: z.enum(["json", "csv"]).default("json"),
  })
  .refine(({ from, to }) => (from && to ? from <= to : !from && !to));

/**
 * Give the VAT of a period per country, rate and currency, as JSON or CSV. The month before is the
 * default, because it is the next one to declare.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { format, ...period } = parseInput(schema, req.query);
  const { invoices, invoiceStore, config } = await getRuntime(req.scope);
  const thisMonth = dayIn(config.identity.timeZone, new Date()).slice(0, 7);
  const to = period.to ?? addDays(`${thisMonth}-01`, -1);
  const from = period.from ?? `${to.slice(0, 7)}-01`;
  // An invoice that the last hour missed must not be missing from a declaration.
  await invoices.catchUp();
  const totals = (await invoiceStore.vatTotals(from, to)).map((row) => ({
    ...row,
    net: roundMoney(row.invoiced_net - row.credited_net, row.currency_code),
    vat: roundMoney(row.invoiced_vat - row.credited_vat, row.currency_code),
  }));
  if (format === "json") res.json({ from, to, totals });
  else sendCsv(res, `vat-${from}-${to}.csv`, totals);
}

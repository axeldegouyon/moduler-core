import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { AD_CHANNELS } from "../../../../modules/reporting/models";
import { z } from "@medusajs/framework/zod";
import { addDays, dayIn } from "../../../../lib/day";
import { parseInput, sendCsv } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";

const MAX_DAYS = 366;
/** The days shown when none is asked for, with today. */
const DEFAULT_DAYS = 30;
const schema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    format: z.enum(["json", "csv"]).default("json"),
  })
  .refine(({ from, to }) => {
    if (!from || !to) return !from && !to;
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    return days >= 0 && days < MAX_DAYS;
  });

/** Give the profit and loss of each day, the last ones by default, as JSON or CSV. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { format, ...period } = parseInput(schema, req.query);
  const { economics, config } = await getRuntime(req.scope);
  const to = period.to ?? dayIn(config.identity.timeZone, new Date());
  const from = period.from ?? addDays(to, 1 - DEFAULT_DAYS);
  const days = await economics.listDays(from, to);
  if (format === "json") {
    res.json({ from, to, currency_code: economics.currency, days });
    return;
  }
  sendCsv(
    res,
    `daily-pnl-${from}-${to}.csv`,
    days.map(({ adSpend, note, ...day }) => ({
      ...day,
      ...Object.fromEntries(
        AD_CHANNELS.map((channel) => [`ad_spend_${channel}`, adSpend[channel] ?? 0]),
      ),
      cause: note?.cause,
    })),
  );
}

import {
  addDays,
  type CoreServices,
  dayIn,
  type FeatureRoutes,
  longText,
  parseInput,
  readBody,
  readCsv,
  readQuery,
  sendCsv,
  shortText,
} from "@moduler/core/module";
import { currencyCodeSchema, z } from "@moduler/sdk";
import type { Reports } from "./reports.ts";
import type { ReportingSettings } from "./settings.ts";

/** What the routes work with. */
interface Services extends Pick<CoreServices, "config"> {
  reports: Reports;
  settings: ReportingSettings;
}

const MAX_DAYS = 366;
const DEFAULT_DAYS = 30;
const formatSchema = z.enum(["json", "csv"]).default("json");
const periodSchema = z
  .object({
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    format: formatSchema,
  })
  .refine(({ from, to }) => {
    if (!from || !to) return !from && !to;
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    return days >= 0 && days < MAX_DAYS;
  });
const spendSchema = z.strictObject({
  day: z.iso.date(),
  channel: shortText,
  amount: z.coerce.number().nonnegative(),
  currency_code: currencyCodeSchema,
});
const spendsSchema = z.array(spendSchema).min(1).max(5000);
const importSchema = z.union([
  z.strictObject({ rows: spendsSchema }),
  z.strictObject({ csv: z.string().min(1).max(2_000_000) }),
]);

/** Where the operators read what the store earns. */
export const routes: FeatureRoutes<Services> = {
  admin(app, own) {
    app.get("/economics", async (c) => {
      const { format } = readQuery(c, z.object({ format: formatSchema }));
      const { reports, settings } = own(c);
      const variants = await reports.variants();
      if (format === "csv") {
        const rows = variants.map(({ componentIds: _parts, ...row }) => row);
        return sendCsv(c, "unit-economics.csv", rows);
      }
      return c.json({ variants, currency_code: reports.currency, settings });
    });
    app.get("/days", async (c) => {
      const { format, ...period } = readQuery(c, periodSchema);
      const { reports, config } = own(c);
      const to = period.to ?? dayIn(config.identity.timeZone, new Date());
      const from = period.from ?? addDays(to, 1 - DEFAULT_DAYS);
      const days = await reports.days(from, to);
      const { currency: currency_code, channels } = reports;
      if (format === "json") return c.json({ from, to, currency_code, channels, days });
      // A channel whose module is gone still has what it cost.
      const names = [
        ...channels.map(({ name }) => name),
        ...days.flatMap((day) => Object.keys(day.adSpend)),
      ];
      const rows = days.map(({ adSpend, note, ...day }) => ({
        ...day,
        ...Object.fromEntries(
          [...new Set(names)].map((name) => [`ad_spend_${name}`, adSpend[name] ?? 0]),
        ),
        cause: note?.cause,
      }));
      return sendCsv(c, `daily-pnl-${from}-${to}.csv`, rows);
    });
    app.post("/days/notes", async (c) => {
      const { day, cause } = await readBody(
        c,
        z.strictObject({ day: z.iso.date(), cause: longText }),
      );
      await own(c).reports.saveNote(day, cause, c.var.operator.id);
      return c.body(null, 204);
    });
    app.post("/ad-spend", async (c) => {
      const body = await readBody(c, importSchema);
      const isCsv = "csv" in body;
      const rows = isCsv
        ? parseInput(spendsSchema, readCsv(body.csv, Object.keys(spendSchema.shape)))
        : body.rows;
      await own(c).reports.saveAdSpend(rows, isCsv ? "csv" : "manual");
      return c.json({ rows: rows.length });
    });
  },
};

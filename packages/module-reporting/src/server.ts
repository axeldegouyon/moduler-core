import { defineFeature, defineJob, jobOf, ownTables } from "@moduler/sdk/feature";
import { ALERTS } from "./i18n/index.ts";
import reportingModule from "./index.ts";
import { Reports } from "./reports.ts";
import { routes } from "./routes.ts";
import type { ReportingTables } from "./tables.ts";

/** Looks at the products whose cost has just changed. */
const checkMargins = defineJob<{ ids: readonly string[] }>("check-margins");

export default defineFeature(reportingModule, {
  tables: ownTables<ReportingTables>("ad_spend_day", "day_note"),
  routes,
  alerts: ALERTS,
  build(core) {
    const { config, settings, queue } = core;
    const reports = new Reports(core);
    return {
      services: { reports, config, settings },
      jobs: [jobOf(checkMargins, ({ ids }) => reports.checkMargins(ids))],
      tasks: [{ name: "check-margins", cron: "30 3 * * *", run: () => reports.checkMargins() }],
      hooks: {
        "costs.changed": (db, { variantIds }) => queue.send(db, checkMargins, { ids: variantIds }),
      },
    };
  },
});

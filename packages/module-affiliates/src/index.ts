import { defineModule, eventFields, z } from "@moduler/sdk";
import { PAGES } from "./i18n/index.ts";
import { settings } from "./settings.ts";

/** The people who bring customers, what they earn and how they are paid. */
export default defineModule({
  family: "feature",
  name: "affiliates",
  title: "Affiliates",
  settings,
  // `r` is the link that an affiliate shares: `/r/their-name`.
  addresses: { affiliates: { fr: "affilies", es: "afiliados" }, r: {} },
  pages: PAGES,
  // Who sent a visitor is only kept when this visitor agrees.
  purposes: () => ["MARKETING"],
  events: {
    "affiliate.attributed": {
      properties: z.strictObject({
        order_id: eventFields.id,
        affiliate_id: eventFields.id,
        source: z.enum(["CODE", "LINK"]),
      }),
    },
  },
  options: ({ modules }) => ({
    payoutProviders: modules
      .filter(({ payoutAccount }) => payoutAccount)
      .map(({ name, title }) => ({ value: name, title })),
  }),
  forBrowser: ({ attributionWindowDays, sessionDays }) => ({ attributionWindowDays, sessionDays }),
});

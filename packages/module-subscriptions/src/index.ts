import { currencyCodeSchema, defineModule, eventFields, z } from "@moduler/sdk";
import { PAGES } from "./i18n/index.ts";
import { settings } from "./settings.ts";

const { id, money, quantity } = eventFields;
const about = { subscription_id: id, variant_id: id, interval_days: quantity };

/** Products that are delivered and charged again and again. */
export default defineModule({
  family: "feature",
  name: "subscriptions",
  title: "Subscriptions",
  settings,
  // Nobody is there to type in a card when a delivery is charged.
  needs: ["cards"],
  access: { "": "care", products: "shared" },
  addresses: { subscription: { fr: "abonnement", es: "suscripcion", de: "abonnement" } },
  pages: PAGES,
  events: {
    "subscription.created": { properties: z.strictObject(about) },
    "subscription.renewed": {
      properties: z.strictObject({
        ...{ ...about, order_id: id, value: money, currency: currencyCodeSchema },
      }),
    },
    "subscription.payment_failed": { properties: z.strictObject({ ...about, attempt: quantity }) },
    "subscription.paused": { properties: z.strictObject(about) },
    "subscription.cancelled": { properties: z.strictObject(about) },
  },
  // The terms of the store name them.
  forBrowser: ({ discountPercent, noticeDays, postponeDays, retryAttempts, retryDays }) => ({
    ...{ discountPercent, noticeDays, postponeDays, retryAttempts, retryDays },
  }),
});

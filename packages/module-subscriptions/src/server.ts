import { defineFeature, jobOf, ownTables } from "@moduler/core/module";
import { MODELS } from "./emails.ts";
import { ALERTS, EMAILS } from "./i18n/index.ts";
import subscriptionsModule from "./index.ts";
import { SubscriptionNotices } from "./notices.ts";
import { SubscriptionOffers } from "./offers.ts";
import { announceRenewal, chargeRenewal, SubscriptionRenewals } from "./renewals.ts";
import { routes } from "./routes.ts";
import { Subscriptions } from "./subscriptions.ts";
import type { SubscriptionTables } from "./tables.ts";

export default defineFeature(subscriptionsModule, {
  tables: ownTables<SubscriptionTables>(
    "subscription",
    "subscription_offer",
    "subscription_renewal",
  ),
  routes,
  alerts: ALERTS,
  emails: { models: MODELS, words: EMAILS },
  build(core) {
    const { settings, links, customers, carts } = core;
    const offers = new SubscriptionOffers(settings);
    const notices = new SubscriptionNotices(core);
    const subscriptions = new Subscriptions({ ...core, offers, notices });
    const renewals = new SubscriptionRenewals({ ...core, subscriptions, offers, notices });
    return {
      services: { subscriptions, renewals, links, customers, carts, settings },
      jobs: [
        jobOf(announceRenewal, ({ id }) => renewals.announceOne(id)),
        jobOf(chargeRenewal, ({ id }) => renewals.charge(id)),
      ],
      tasks: [
        { name: "renew-subscriptions", cron: "*/30 * * * *", run: () => renewals.run() },
        {
          name: "end-subscriptions",
          cron: "20 4 * * *",
          run: () => subscriptions.endWithdrawn(),
        },
      ],
      hooks: {
        "products.shown": async (db, { ids }) =>
          new Map(
            [...(await offers.ofProducts(db, ids))].map(([id, intervals]) => [
              id,
              { extra: { intervals } },
            ]),
          ),
        "products.read": async (db, { ids }) =>
          new Map(
            [...(await offers.ofProducts(db, ids))].map(([id, intervals]) => [
              id,
              { product: { intervals } },
            ]),
          ),
        "product.saved": (db, product) => offers.save(db, product),
        "product.withdrawing": async (db, { id }) => {
          const count = await subscriptions.subscribersOf(db, id);
          return count > 0
            ? `Subscriptions to it: ${count}. They end tonight without a charge, with an email`
            : undefined;
        },
        "cart.adding": offers.check,
        "cart.prices": offers.price,
        "order.checking": (db, { cart, priced }) => subscriptions.check(db, cart, priced),
        "order.placed": async (db, placement) => {
          await subscriptions.start(db, placement);
          await renewals.settle(db, placement);
        },
        "customer.leaving": (db, { customerId }) => subscriptions.endAll(db, customerId),
        "address.removing": (db, { addressId }) => subscriptions.keepsAddress(db, addressId),
        "payments.planned": (db) => subscriptions.byPayment(db),
        "customers.deleting": (db, { ids }) => subscriptions.ownersAmong(db, ids),
        "person.export": async (db, { customerIds }) => ({
          subscriptions: await subscriptions.ofPerson(db, customerIds),
        }),
        "data.purge": (db, { now }) => subscriptions.purge(db, now),
      },
    };
  },
});

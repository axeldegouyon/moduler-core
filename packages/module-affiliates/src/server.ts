import { defineFeature, jobOf, ownTables } from "@moduler/sdk/feature";
import { Affiliates } from "./affiliates.ts";
import { Commissions } from "./commissions.ts";
import { MODELS } from "./emails.ts";
import { ALERTS, EMAILS } from "./i18n/index.ts";
import affiliatesModule from "./index.ts";
import { Payouts, sendPayout } from "./payouts.ts";
import { routes } from "./routes.ts";
import type { AffiliateTables } from "./tables.ts";

export default defineFeature(affiliatesModule, {
  tables: ownTables<AffiliateTables>(
    "affiliate",
    "affiliate_code",
    "affiliate_payout",
    "commission_entry",
  ),
  routes,
  alerts: ALERTS,
  emails: { models: MODELS, words: EMAILS },
  build(core) {
    const { settings, sessions, consents, carts, config } = core;
    const commissions = new Commissions(core);
    const payouts = new Payouts(core);
    const affiliates = new Affiliates({ ...core, payouts, commissions });
    return {
      services: {
        ...{ affiliates, commissions, payouts, sessions, consents, carts, config },
        audience: affiliates.audience(settings.sessionDays),
      },
      jobs: [jobOf(sendPayout, ({ id }) => payouts.send(id))],
      tasks: [
        { name: "follow-payouts", cron: "25 * * * *", run: () => payouts.follow() },
        { name: "approve-commissions", cron: "0 4 * * *", run: () => commissions.approveDue() },
        { name: "run-payouts", cron: "0 6 * * *", run: () => payouts.runOnSchedule() },
      ],
      hooks: {
        // It gives no discount: it only tells that it knows the code.
        "cart.discounts": async (db, { code }) =>
          code && (await affiliates.ownerOf(db, code))
            ? { offers: [], refusal: null }
            : { offers: [] },
        "order.placed": (db, placement) => affiliates.credit(db, placement),
        "order.delivered": (db, { order, withdrawalEnds }) =>
          commissions.schedule(db, order.id, withdrawalEnds),
        "order.value_lost": (db, { order, ...loss }) =>
          commissions.reverse(db, { orderId: order.id, ...loss }),
        "order.disputed": (db, { orderId, isOpen }) => commissions.hold(db, orderId, isOpen),
        "payout.reported": (db, { provider, webhook }) => payouts.read(db, provider, webhook),
        "person.export": async (db, { email }) => ({
          affiliate: await affiliates.ofPerson(db, email),
        }),
        // The store may owe them money: an operator ends it.
        "person.erase": async (db, { email }) => {
          if (await affiliates.find(db, email)) await core.alerts.raise("affiliateErasure", {}, db);
        },
      },
    };
  },
});

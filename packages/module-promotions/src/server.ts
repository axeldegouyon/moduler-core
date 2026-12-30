import { defineFeature, ownTables } from "@moduler/sdk/feature";
import { discountsOf } from "./evaluate.ts";
import { ALERTS } from "./i18n/index.ts";
import promotionsModule from "./index.ts";
import { Promotions } from "./promotions.ts";
import { routes } from "./routes.ts";
import type { PromotionTables } from "./tables.ts";

const DAY_MS = 86_400_000;

export default defineFeature(promotionsModule, {
  tables: ownTables<PromotionTables>("promotion", "promotion_target", "promotion_code"),
  routes,
  alerts: ALERTS,
  build(core) {
    const { settings, products } = core;
    const promotions = new Promotions(core);
    return {
      services: { promotions, products },
      hooks: {
        "cart.discounts": discountsOf,
        "order.placed": (db, { priced }) =>
          promotions.use(
            db,
            priced.code,
            priced.discounts.flatMap(({ source, source_id }) =>
              source === promotionsModule.name ? [source_id] : [],
            ),
          ),
        "order.cancelled": (db, { order }) => promotions.giveBack(db, order.id),
        "marketing.offer": (db, { event, email, reason }) =>
          promotions.offer(
            db,
            event === "cart.abandoned"
              ? settings.cartAbandonedOffer
              : settings.customerInactiveOffer,
            { email, reason },
          ),
        "person.export": async (db, { email }) => ({ codes: await promotions.ofPerson(db, email) }),
        "person.erase": (db, { email }) => promotions.forget(db, email),
        "data.purge": (db, { now }) =>
          promotions.purge(db, new Date(now.getTime() - settings.keepCodesDays * DAY_MS)),
      },
    };
  },
});

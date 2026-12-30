import { defineFeature, ownTables } from "@moduler/sdk/feature";
import reviewsModule from "./index.ts";
import { Reviews } from "./reviews.ts";
import { routes } from "./routes.ts";
import type { ReviewTables } from "./tables.ts";

export default defineFeature(reviewsModule, {
  tables: ownTables<ReviewTables>("review", "review_photo"),
  routes,
  build(core) {
    const reviews = new Reviews(core);
    return {
      services: { reviews },
      tasks: [{ name: "ask-for-reviews", cron: "35 * * * *", run: () => reviews.ask() }],
      hooks: {
        "products.shown": (db, { ids }) => reviews.ratings(db, ids),
        "marketing.event": async (_db, { name, properties, locale }) =>
          name === "review.requested"
            ? { review_url: reviews.invite(String(properties["order_id"]), locale) }
            : undefined,
        "orders.deleting": (db, { ids }) => reviews.removeOf(db, ids),
        "person.export": async (db, { orderIds }) => ({
          reviews: await reviews.ofOrders(db, orderIds),
        }),
        "person.erase": (db, { orderIds }) => reviews.removeOf(db, orderIds),
      },
    };
  },
});

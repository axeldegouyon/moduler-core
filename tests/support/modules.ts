import type { FeatureFamily, InstalledModule, ModuleDefinition } from "@moduler/contracts";
import affiliates from "@moduler/module-affiliates";
import installAffiliates from "@moduler/module-affiliates/install";
import removeAffiliates from "@moduler/module-affiliates/remove";
import createAffiliates from "@moduler/module-affiliates/server";
import promotions from "@moduler/module-promotions";
import installPromotions from "@moduler/module-promotions/install";
import removePromotions from "@moduler/module-promotions/remove";
import createPromotions from "@moduler/module-promotions/server";
import physical from "@moduler/module-product-physical";
import installPhysical from "@moduler/module-product-physical/install";
import removePhysical from "@moduler/module-product-physical/remove";
import createPhysical from "@moduler/module-product-physical/server";
import reporting from "@moduler/module-reporting";
import installReporting from "@moduler/module-reporting/install";
import removeReporting from "@moduler/module-reporting/remove";
import createReporting from "@moduler/module-reporting/server";
import reviews from "@moduler/module-reviews";
import installReviews from "@moduler/module-reviews/install";
import removeReviews from "@moduler/module-reviews/remove";
import createReviews from "@moduler/module-reviews/server";
import subscriptions from "@moduler/module-subscriptions";
import installSubscriptions from "@moduler/module-subscriptions/install";
import removeSubscriptions from "@moduler/module-subscriptions/remove";
import createSubscriptions from "@moduler/module-subscriptions/server";
import type { Affiliates } from "../../packages/module-affiliates/src/affiliates.js";
import type { Commissions } from "../../packages/module-affiliates/src/commissions.js";
import type { Payouts } from "../../packages/module-affiliates/src/payouts.js";
import type { Promotions } from "../../packages/module-promotions/src/promotions.js";
import type { Services as PhysicalServices } from "../../packages/module-product-physical/src/routes.js";
import type { Reports } from "../../packages/module-reporting/src/reports.js";
import type { Reviews } from "../../packages/module-reviews/src/reviews.js";
import type { SubscriptionRenewals } from "../../packages/module-subscriptions/src/renewals.js";
import type { Subscriptions } from "../../packages/module-subscriptions/src/subscriptions.js";
import type { AffiliateTables } from "../../packages/module-affiliates/src/tables.js";
import type { PromotionTables } from "../../packages/module-promotions/src/tables.js";
import type { PhysicalTables } from "../../packages/module-product-physical/src/tables.js";
import type { ReportingTables } from "../../packages/module-reporting/src/tables.js";
import type { ReviewTables } from "../../packages/module-reviews/src/tables.js";
import type { SubscriptionTables } from "../../packages/module-subscriptions/src/tables.js";
import type { TestStore } from "./store.js";

/** @param definition A module. @param parts Its other files. @returns It, as a store loads it. */
const moduleOf = (
  definition: unknown,
  parts: Pick<InstalledModule<FeatureFamily>, "create" | "install" | "remove">,
): InstalledModule => ({ definition: definition as ModuleDefinition, ...parts });

/** Every feature that Moduler publishes, as in the `local/modules/` folder of a store. */
export const FEATURES: readonly InstalledModule[] = [
  moduleOf(physical, {
    create: createPhysical,
    install: installPhysical,
    remove: removePhysical,
  }),
  moduleOf(affiliates, {
    create: createAffiliates,
    install: installAffiliates,
    remove: removeAffiliates,
  }),
  moduleOf(promotions, {
    create: createPromotions,
    install: installPromotions,
    remove: removePromotions,
  }),
  moduleOf(reporting, {
    create: createReporting,
    install: installReporting,
    remove: removeReporting,
  }),
  moduleOf(reviews, {
    create: createReviews,
    install: installReviews,
    remove: removeReviews,
  }),
  moduleOf(subscriptions, {
    create: createSubscriptions,
    install: installSubscriptions,
    remove: removeSubscriptions,
  }),
];

/** The services of the features, by the folder of each one. */
export interface FeatureServices {
  affiliates: { affiliates: Affiliates; commissions: Commissions; payouts: Payouts };
  "product-physical": PhysicalServices;
  promotions: { promotions: Promotions };
  reporting: { reports: Reports };
  reviews: { reviews: Reviews };
  subscriptions: { subscriptions: Subscriptions; renewals: SubscriptionRenewals };
}

/** The tables of the features, by the folder of each one. */
export interface FeatureTables {
  affiliates: AffiliateTables;
  "product-physical": PhysicalTables;
  promotions: PromotionTables;
  reporting: ReportingTables;
  reviews: ReviewTables;
  subscriptions: SubscriptionTables;
}

/** @param store A store. @param orderId An order. @returns The token of the link that asks for a review. */
export function reviewToken(store: TestStore, orderId: string): string {
  const { reviews } = store.own("reviews");
  return reviews.invite(orderId, "en").split("#token=")[1]!;
}

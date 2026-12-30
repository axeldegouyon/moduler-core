import type { Of, Titled } from "@moduler/sdk/admin";
import type { Promotions } from "../promotions.ts";

/** What the routes of the admin answer. */
export type PromotionList = Of<Promotions["list"]>;
type BarePromotion = Of<Promotions["read"]>;
export type Promotion = Omit<BarePromotion, "products"> & {
  products: Titled<BarePromotion["products"]>;
};
export type CodeList = Of<Promotions["codes"]>;

import type { Item, Of } from "@moduler/sdk/admin";
import type { Reports } from "../reports.ts";

/** What the routes of the admin answer. */
export type VariantMargin = Item<Of<Reports["variants"]>>;
export type DayResult = Item<Of<Reports["days"]>>;

import type { Item, Of } from "@moduler/sdk/admin";
import type { Affiliates } from "../affiliates.ts";
import type { Commissions } from "../commissions.ts";
import type { Payouts } from "../payouts.ts";

/** What the routes of the admin answer. */
export type Affiliate = Item<Of<Affiliates["list"]>>;
export type Commission = Item<Of<Commissions["list"]>>;
export type Payout = Item<Of<Payouts["list"]>>;

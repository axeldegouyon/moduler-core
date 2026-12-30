import type { Item, Of } from "@moduler/admin";
import type { Subscriptions } from "../subscriptions.ts";

/** What the routes of the admin answer. */
export type SubscriptionList = Of<Subscriptions["search"]>;
export type Subscription = Item<SubscriptionList["subscriptions"]>;

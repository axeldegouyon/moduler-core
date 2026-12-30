import type { Default } from "@moduler/sdk/feature";

/** A product that can be delivered again and again. */
export interface SubscriptionOfferTable {
  product_id: string;
  /** The days between two deliveries, the shortest first. */
  intervals: number[];
}

/** A product shipped again and again. */
export interface SubscriptionTable {
  id: string;
  customer_id: string;
  variant_id: string;
  shipping_method_id: string | null;
  shipping_address_id: string;
  payment_provider: string;
  payment_method_ref: string;
  quantity: number;
  interval_days: number;
  next_renewal_on: string;
  amount: number;
  currency_code: string;
  status: Default<"ACTIVE" | "PAUSED" | "CANCELLED">;
  is_ending: Default<boolean>;
  mandate_text: string;
  mandate_version: string;
  mandate_at: Date;
  first_line_id: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  cancelled_at: Date | null;
}

/** One renewal of a subscription. */
export interface SubscriptionRenewalTable {
  id: string;
  subscription_id: string;
  renewal_on: string;
  order_id: string | null;
  cart_id: string | null;
  status: Default<"PENDING" | "PAID" | "SKIPPED" | "POSTPONED" | "FAILED">;
  amount: number;
  currency_code: string;
  notified_at: Date | null;
  attempts: Default<number>;
  next_attempt_at: Date | null;
  last_error: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** The tables of the module. */
export interface SubscriptionTables {
  subscription: SubscriptionTable;
  subscription_offer: SubscriptionOfferTable;
  subscription_renewal: SubscriptionRenewalTable;
}

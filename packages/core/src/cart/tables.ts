import type { Address } from "../platform/address.js";
import type { Default, NullableJson } from "../platform/database.js";

/** A cart. It becomes one order at most. */
export interface CartTable {
  id: string;
  kind: Default<"STORE" | "ONE_CLICK" | "RENEWAL" | "OPERATOR">;
  region_id: string;
  currency_code: string;
  locale: string;
  customer_id: string | null;
  email: string | null;
  shipping_address: NullableJson<Address>;
  billing_address: NullableJson<Address>;
  shipping_method_id: string | null;
  promotion_code_id: string | null;
  affiliate_id: string | null;
  affiliate_source: "CODE" | "LINK" | null;
  subject_id: string | null;
  user_agent: string | null;
  mandate_text: string | null;
  mandate_version: string | null;
  mandate_at: Date | null;
  created_by: string | null;
  order_id: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** A line of a cart. */
export interface CartLineTable {
  id: string;
  cart_id: string;
  variant_id: string;
  quantity: number;
  unit_price: number | null;
  interval_days: number | null;
  created_at: Default<Date>;
}

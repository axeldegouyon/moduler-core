import type { Default, Json } from "../platform/database.js";
import type { PriceRules } from "./rules.js";

/** The price of a variant from a quantity. */
export interface VariantPriceTable {
  variant_id: string;
  currency_code: string;
  min_quantity: Default<number>;
  amount: number;
}

/** A sale. */
export interface PriceListTable {
  id: string;
  name: string;
  is_active: Default<boolean>;
  starts_at: Date | null;
  ends_at: Date | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** The price of a variant in a sale. */
export interface PriceListPriceTable {
  price_list_id: string;
  variant_id: string;
  currency_code: string;
  amount: number;
}

/** What a variant cost from a moment on, for the lowest price of 30 days. */
export interface PriceChangeTable {
  variant_id: string;
  currency_code: string;
  changed_at: Date;
  amount: number;
  on_sale: boolean;
}

/** How the store made its prices from a moment on, for the lowest price of 30 days. */
export interface PriceRuleTable {
  changed_at: Date;
  rules: Json<PriceRules>;
}

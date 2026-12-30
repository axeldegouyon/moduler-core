import type { Default } from "@moduler/sdk/feature";

/** The rule of a discount. */
export interface PromotionTable {
  id: string;
  name: string;
  status: Default<"DRAFT" | "ACTIVE">;
  kind: "PERCENT" | "FIXED";
  value: number;
  currency_code: string | null;
  applies_to: Default<"ITEMS" | "SHIPPING">;
  is_automatic: Default<boolean>;
  minimum_amount: number | null;
  minimum_currency: string | null;
  starts_at: Date | null;
  ends_at: Date | null;
  usage_limit: number | null;
  used: Default<number>;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** What a promotion is limited to. */
export interface PromotionTargetTable {
  id: string;
  promotion_id: string;
  product_id: string | null;
  category_id: string | null;
}

/** A code that gives a promotion. */
export interface PromotionCodeTable {
  id: string;
  promotion_id: string;
  code: string;
  recipient_email: string | null;
  reason: string | null;
  expires_at: Date | null;
  usage_limit: number | null;
  used: Default<number>;
  created_at: Default<Date>;
}

/** The tables of the module. */
export interface PromotionTables {
  promotion: PromotionTable;
  promotion_target: PromotionTargetTable;
  promotion_code: PromotionCodeTable;
}

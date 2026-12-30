import type { Default } from "@moduler/core/module";

/** Someone who brings customers. */
export interface AffiliateTable {
  id: string;
  handle: string;
  display_name: string;
  contact_email: string;
  commission_rate: number;
  status: Default<"ACTIVE" | "PAUSED" | "CLOSED">;
  payout_provider: string | null;
  payout_account: string | null;
  payout_ready_at: Date | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** A code that credits an affiliate. A promotion may have the same one, which lowers the price. */
export interface AffiliateCodeTable {
  code: string;
  affiliate_id: string;
  created_at: Default<Date>;
}

/** Commissions paid together. */
export interface AffiliatePayoutTable {
  id: string;
  affiliate_id: string;
  provider: string;
  amount: number;
  currency_code: string;
  status: Default<"PENDING" | "APPROVED" | "SENT" | "PAID" | "FAILED">;
  idempotency_key: string;
  provider_ref: string | null;
  failure_reason: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  paid_at: Date | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** What an order brings to an affiliate, or takes back. */
export interface CommissionEntryTable {
  id: string;
  order_id: string;
  affiliate_id: string;
  source: "CODE" | "LINK";
  cause: string | null;
  payout_id: string | null;
  base_amount: number;
  rate: number;
  amount: number;
  currency_code: string;
  status: Default<"PENDING" | "APPROVED" | "VOIDED" | "PAID">;
  approve_after: Date | null;
  is_held: Default<boolean>;
  created_at: Default<Date>;
  updated_at: Default<Date>;
}

/** The tables of the module. */
export interface AffiliateTables {
  affiliate: AffiliateTable;
  affiliate_code: AffiliateCodeTable;
  affiliate_payout: AffiliatePayoutTable;
  commission_entry: CommissionEntryTable;
}

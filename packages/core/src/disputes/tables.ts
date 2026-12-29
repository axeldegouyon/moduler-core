import type { Default } from "../platform/database.js";

/** A payment that the bank of a customer contests. */
export interface PaymentDisputeTable {
  id: string;
  provider: string;
  provider_ref: string;
  payment_id: string | null;
  order_id: string | null;
  amount: number;
  currency_code: string;
  reason: string;
  status: "OPEN" | "UNDER_REVIEW" | "WON" | "LOST";
  due_by: Date | null;
  opened_at: Date;
  closed_at: Date | null;
  reported_at: Date;
  closed_by: string | null;
  created_at: Default<Date>;
}

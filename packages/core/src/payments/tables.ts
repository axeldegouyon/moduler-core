import type { Default } from "../platform/database.js";

/** A payment, as its provider sees it. */
export interface PaymentTable {
  id: string;
  cart_id: string | null;
  order_id: string | null;
  provider: string;
  provider_ref: string | null;
  /** The money that was taken, when the provider gives it another id: a dispute names it. */
  capture_ref: string | null;
  /** The card that pays, or that paid. */
  card_ref: string | null;
  saves_card: Default<boolean>;
  status: "WAITING" | "PENDING" | "HELD" | "PAID" | "REFUSED" | "CANCELLED";
  amount: number;
  refunded: Default<number>;
  currency_code: string;
  refusal: string | null;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  held_at: Date | null;
  paid_at: Date | null;
  cancelled_at: Date | null;
}

/** Who a customer is for a provider, which keeps their cards. */
export interface PaymentCustomerTable {
  customer_id: string;
  provider: string;
  provider_ref: string;
}

/** Money given back. */
export interface RefundTable {
  id: string;
  order_id: string;
  payment_id: string;
  return_id: string | null;
  amount: number;
  currency_code: string;
  status: Default<"PENDING" | "DONE" | "FAILED">;
  note: string | null;
  provider_ref: string | null;
  idempotency_key: string;
  created_by: string | null;
  created_at: Default<Date>;
  done_at: Date | null;
}

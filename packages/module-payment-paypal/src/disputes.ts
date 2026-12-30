import type { DisputeReport, DisputeStatus } from "@moduler/sdk/service";

/** What each result means for the store. */
const OUTCOMES: Readonly<Record<string, DisputeStatus>> = {
  RESOLVED_BUYER_FAVOUR: "LOST",
  // The store accepted the customer's claim.
  ACCEPTED: "LOST",
  RESOLVED_SELLER_FAVOUR: "WON",
  RESOLVED_WITH_PAYOUT: "WON",
  CANCELED_BY_BUYER: "WON",
  DENIED: "WON",
  // Another dispute on the same payment goes on.
  NONE: "WON",
};

/** A dispute, as PayPal sends it. */
export interface PayPalDispute {
  dispute_id: string;
  create_time: string;
  update_time?: string;
  reason?: string;
  status: string;
  dispute_amount: { currency_code: string; value: string };
  disputed_transactions?: { seller_transaction_id?: string }[];
  dispute_outcome?: { outcome_code?: string };
  seller_response_due_date?: string;
}

/**
 * Read a dispute.
 *
 * @param dispute What PayPal says of it.
 * @param sentAt When it said so.
 * @returns It, in the words of the store.
 */
export function readDispute(dispute: PayPalDispute, sentAt: string): DisputeReport {
  const { dispute_amount: amount, seller_response_due_date: due } = dispute;
  return {
    ref: dispute.dispute_id,
    paymentRef: dispute.disputed_transactions?.[0]?.seller_transaction_id ?? null,
    amount: Number(amount.value),
    currencyCode: amount.currency_code.toLowerCase(),
    reason: (dispute.reason ?? "OTHER").toLowerCase(),
    status: statusOf(dispute),
    dueBy: due ? new Date(due) : null,
    openedAt: new Date(dispute.create_time),
    reportedAt: new Date(dispute.update_time ?? sentAt),
  };
}

/** @param dispute PayPal's dispute. @returns Its status for the store. */
function statusOf({ status, dispute_outcome }: PayPalDispute): DisputeStatus {
  // A result this version does not know waits for an operator instead of a guess about money.
  if (status === "RESOLVED") return OUTCOMES[dispute_outcome?.outcome_code ?? ""] ?? "UNDER_REVIEW";
  return status === "OPEN" || status === "WAITING_FOR_SELLER_RESPONSE" ? "OPEN" : "UNDER_REVIEW";
}

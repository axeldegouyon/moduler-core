import type { DisputeReport, DisputeStatus } from "@moduler/sdk/service";
import { stripeUnits } from "./units.ts";

/** What each of Stripe's statuses means for the store. */
const STATUSES: Readonly<Record<string, DisputeStatus>> = {
  warning_needs_response: "OPEN",
  needs_response: "OPEN",
  // A dispute that was lost, and that the bank can still be asked to look at again.
  appeal_needs_response: "OPEN",
  warning_under_review: "UNDER_REVIEW",
  under_review: "UNDER_REVIEW",
  appeal_under_review: "UNDER_REVIEW",
  // An inquiry that never became a chargeback, or one that Stripe prevented: nothing is taken.
  warning_closed: "WON",
  prevented: "WON",
  won: "WON",
  lost: "LOST",
};

/** A dispute, as Stripe sends it. */
export interface StripeDispute {
  id: string;
  amount: number;
  currency: string;
  payment_intent: string | { id: string } | null;
  reason: string;
  status: string;
  created: number;
  evidence_details?: { due_by?: number | null } | null;
}

/**
 * Read a dispute.
 *
 * @param dispute What Stripe says of it.
 * @param reportedAt When.
 * @returns It, in the words of the store.
 */
export function readDispute(dispute: StripeDispute, reportedAt: Date): DisputeReport {
  const currencyCode = dispute.currency.toLowerCase();
  const due = dispute.evidence_details?.due_by;
  const intent = dispute.payment_intent;
  return {
    ref: dispute.id,
    paymentRef: (typeof intent === "string" ? intent : intent?.id) ?? null,
    amount: dispute.amount / stripeUnits(currencyCode),
    currencyCode,
    reason: dispute.reason,
    status: STATUSES[dispute.status] ?? "UNDER_REVIEW",
    dueBy: due ? new Date(due * 1000) : null,
    openedAt: new Date(dispute.created * 1000),
    reportedAt,
  };
}

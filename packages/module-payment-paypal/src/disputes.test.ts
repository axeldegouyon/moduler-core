import { expect, it } from "vitest";
import { type PayPalDispute, readDispute } from "./disputes.ts";

const DISPUTE: PayPalDispute = {
  ...{ dispute_id: "PP-D-1", create_time: "2026-05-01T09:00:00Z" },
  ...{ reason: "MERCHANDISE_OR_SERVICE_NOT_RECEIVED", status: "WAITING_FOR_SELLER_RESPONSE" },
  dispute_amount: { currency_code: "EUR", value: "21.90" },
  disputed_transactions: [{ seller_transaction_id: "CAPTURE-1" }],
  seller_response_due_date: "2026-05-11T09:00:00Z",
};
const read = (over: Partial<PayPalDispute> = {}) =>
  readDispute({ ...DISPUTE, ...over }, "2026-05-01T10:00:00Z");

it("reads what is disputed, for how much and until when", () => {
  expect(read()).toEqual({
    ...{ ref: "PP-D-1", paymentRef: "CAPTURE-1", amount: 21.9, currencyCode: "eur" },
    ...{ status: "OPEN", reason: "merchandise_or_service_not_received" },
    dueBy: new Date("2026-05-11T09:00:00Z"),
    openedAt: new Date("2026-05-01T09:00:00Z"),
    reportedAt: new Date("2026-05-01T10:00:00Z"),
  });
});

it.each([
  ["RESOLVED_BUYER_FAVOUR", "LOST"],
  ["ACCEPTED", "LOST"],
  ["RESOLVED_SELLER_FAVOUR", "WON"],
  ["CANCELED_BY_BUYER", "WON"],
  ["SOMETHING_NEW", "UNDER_REVIEW"],
])("reads the result %s as %s", (outcome_code, expected) => {
  expect(read({ status: "RESOLVED", dispute_outcome: { outcome_code } }).status).toBe(expected);
});

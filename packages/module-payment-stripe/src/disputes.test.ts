import { expect, it } from "vitest";
import { readDispute, type StripeDispute } from "./disputes.ts";

const seconds = (iso: string) => Date.parse(iso) / 1000;
const AT = new Date("2026-05-01T10:00:00Z");
const DISPUTE: StripeDispute = {
  ...{ id: "dp_1", amount: 2190, currency: "eur", payment_intent: "pi_1", reason: "fraudulent" },
  ...{ status: "needs_response", created: seconds("2026-05-01T09:59:00Z") },
  evidence_details: { due_by: seconds("2026-05-10T23:59:00Z") },
};
const read = (over: Partial<StripeDispute> = {}) => readDispute({ ...DISPUTE, ...over }, AT);

it("reads what is disputed, for how much and until when", () => {
  expect(read()).toEqual({
    ...{ ref: "dp_1", paymentRef: "pi_1", amount: 21.9, currencyCode: "eur", status: "OPEN" },
    ...{ reason: "fraudulent", reportedAt: AT, dueBy: new Date("2026-05-10T23:59:00Z") },
    openedAt: new Date("2026-05-01T09:59:00Z"),
  });
  const yen = read({ amount: 500, currency: "JPY", payment_intent: { id: "pi_2" } });
  expect(yen).toMatchObject({ paymentRef: "pi_2", amount: 500, currencyCode: "jpy" });
  expect(read({ payment_intent: null, evidence_details: null })).toMatchObject({
    ...{ paymentRef: null, dueBy: null },
  });
});

it.each([
  ["under_review", "UNDER_REVIEW"],
  ["appeal_needs_response", "OPEN"],
  ["appeal_under_review", "UNDER_REVIEW"],
  ["warning_closed", "WON"],
  ["won", "WON"],
  ["lost", "LOST"],
  ["something_new", "UNDER_REVIEW"],
])("reads the status %s as %s", (status, expected) => {
  expect(read({ status }).status).toBe(expected);
});

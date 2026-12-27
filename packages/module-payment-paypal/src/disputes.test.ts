import { describe, expect, it, vi } from "vitest";
import { PayPalDisputes } from "./disputes.ts";

describe("PayPalDisputes", () => {
  const verifyWebhook = vi.fn(async () => true);
  const provider = new PayPalDisputes(
    { verifyWebhook },
    { webhookId: "WH-1", environment: "sandbox" },
  );
  const read = (over: object = {}) =>
    provider.read(
      JSON.stringify({
        id: "WH-EVT-1",
        event_type: "CUSTOMER.DISPUTE.CREATED",
        create_time: "2026-05-01T10:00:00Z",
        resource: {
          dispute_id: "PP-D-1",
          create_time: "2026-05-01T09:00:00Z",
          reason: "MERCHANDISE_OR_SERVICE_NOT_RECEIVED",
          status: "WAITING_FOR_SELLER_RESPONSE",
          dispute_amount: { currency_code: "EUR", value: "21.90" },
          disputed_transactions: [{ seller_transaction_id: "CAPTURE-1" }],
          seller_response_due_date: "2026-05-11T09:00:00Z",
          ...over,
        },
      }),
      {},
    );

  it("reads what is disputed, for how much and until when", async () => {
    expect(await read()).toMatchObject({
      eventId: "WH-EVT-1",
      paymentRef: "CAPTURE-1",
      report: { ref: "PP-D-1", amount: 21.9, currencyCode: "eur", status: "OPEN" },
    });
  });

  it.each([
    ["RESOLVED_BUYER_FAVOUR", "LOST"],
    ["ACCEPTED", "LOST"],
    ["RESOLVED_SELLER_FAVOUR", "WON"],
    ["CANCELED_BY_BUYER", "WON"],
    ["SOMETHING_NEW", "UNDER_REVIEW"],
  ])("reads the result %s as %s", async (outcome_code, expected) => {
    const webhook = await read({ status: "RESOLVED", dispute_outcome: { outcome_code } });
    expect(webhook!.report.status).toBe(expected);
  });

  it("refuses a message PayPal does not recognize", async () => {
    verifyWebhook.mockResolvedValueOnce(false);
    expect(await read()).toBeNull();
    expect(provider.isAbout({ event_type: "PAYMENT.CAPTURE.COMPLETED" })).toBe(false);
  });
});

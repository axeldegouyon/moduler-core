import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { StripeDisputes } from "./disputes.ts";

const seconds = (iso: string) => Date.parse(iso) / 1000;

describe("StripeDisputes", () => {
  const provider = new StripeDisputes({ webhookSecret: "whsec_x", apiKey: "sk_test_x" });
  const event = (over: object = {}) => ({
    id: "evt_1",
    type: "charge.dispute.created",
    created: seconds("2026-05-01T10:00:00Z"),
    data: {
      object: {
        id: "dp_1",
        amount: 2190,
        currency: "eur",
        payment_intent: "pi_1",
        reason: "fraudulent",
        status: "needs_response",
        created: seconds("2026-05-01T09:59:00Z"),
        evidence_details: { due_by: seconds("2026-05-10T23:59:00Z") },
        ...over,
      },
    },
  });
  const read = (body: object, secret = "whsec_x", at = Math.floor(Date.now() / 1000)) => {
    const raw = JSON.stringify(body);
    const signature = createHmac("sha256", secret).update(`${at}.${raw}`).digest("hex");
    return provider.read(raw, { "stripe-signature": `t=${at},v1=${signature}` });
  };

  it("reads what is disputed, for how much and until when", async () => {
    expect(await read(event())).toMatchObject({
      eventId: "evt_1",
      paymentRef: "pi_1",
      report: {
        ref: "dp_1",
        amount: 21.9,
        currencyCode: "eur",
        status: "OPEN",
        dueBy: new Date("2026-05-10T23:59:00Z"),
      },
    });
    const yen = await read(event({ amount: 500, currency: "JPY", payment_intent: { id: "pi_2" } }));
    expect(yen).toMatchObject({ paymentRef: "pi_2", report: { amount: 500, currencyCode: "jpy" } });
  });

  it.each([
    ["under_review", "UNDER_REVIEW"],
    ["appeal_needs_response", "OPEN"],
    ["appeal_under_review", "UNDER_REVIEW"],
    ["warning_closed", "WON"],
    ["won", "WON"],
    ["lost", "LOST"],
    ["something_new", "UNDER_REVIEW"],
  ])("reads the status %s as %s", async (status, expected) => {
    expect((await read(event({ status })))!.report.status).toBe(expected);
  });

  it("refuses a message Stripe did not sign, or an old one", async () => {
    expect(await read(event(), "whsec_other")).toBeNull();
    expect(await read(event(), "whsec_x", Math.floor(Date.now() / 1000) - 3600)).toBeNull();
    expect(await provider.read(JSON.stringify(event()), {})).toBeNull();
  });

  it("knows its own webhooks and its test dashboard", () => {
    expect(provider.isAbout({ type: "charge.dispute.closed" })).toBe(true);
    expect(provider.isAbout({ type: "payment_intent.succeeded" })).toBe(false);
    expect(provider.portalUrl("dp_1")).toBe("https://dashboard.stripe.com/test/disputes/dp_1");
  });
});

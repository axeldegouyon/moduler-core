import { PaymentRefusedError, type PaymentRequest } from "@moduler/sdk/service";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StripePayments } from "./adapter.ts";
import { StripeClient } from "./client.ts";
import { FakeStripe, KEYS, signed } from "./stripe.test.fake.ts";

const REQUEST: PaymentRequest = {
  ...{ id: "pay_1", amount: 54.9, currencyCode: "eur", description: "Sample store", locale: "fr" },
  ...{ email: "ada@example.com", returnUrl: "https://example.com", customerRef: null },
  ...{ savesCard: false, card: null },
};
const HELD = { ...REQUEST, customerRef: "cus_1", card: { id: "pm_1", isCustomerAway: true } };

let stripe: FakeStripe;
let payments: StripePayments;
beforeEach(() => {
  stripe = new FakeStripe();
  // The tests answer some requests in its place.
  const http: typeof fetch = (input, init) => stripe.http(input, init);
  payments = new StripePayments(new StripeClient(KEYS.apiKey, http), {
    ...{ ...KEYS, isTest: true, paymentMethodConfiguration: "pmc_1" },
  });
});
const sent = () => Object.fromEntries(stripe.requests.at(-1)!.body);
/** Answers the next request, instead of the fake. */
const answer = (status: number, body: object) =>
  vi.spyOn(stripe, "http").mockResolvedValueOnce(Response.json(body, { status }));

describe("a payment in the form", () => {
  it("is opened without personal data, and taken as soon as it is paid", async () => {
    const opened = await payments.open(REQUEST);
    expect(opened).toMatchObject({
      ...{ status: "WAITING", amount: 54.9, refusal: null },
      next: { kind: "form", data: { client_secret: "pi_1_secret" } },
    });
    expect(sent()).toEqual({
      ...{ amount: "5490", currency: "eur", description: "Sample store" },
      ...{ capture_method: "automatic", "automatic_payment_methods[enabled]": "true" },
      ...{ "metadata[payment_id]": "pay_1", "metadata[amount]": "54.9" },
      payment_method_configuration: "pmc_1",
    });
    expect(stripe.requests[0]!.key).toBe("pay_1");
  });

  it("keeps the card when the customer agreed", async () => {
    await payments.open({ ...REQUEST, customerRef: "cus_1", savesCard: true });
    expect(sent()).toMatchObject({ customer: "cus_1", setup_future_usage: "off_session" });
  });

  it.each([
    ["requires_action", "WAITING"],
    ["processing", "PENDING"],
    ["canceled", "CANCELLED"],
  ] as const)("is read when it is %s", async (status, expected) => {
    const { ref } = await payments.open(REQUEST);
    stripe.intents.get(ref)!.status = status;
    expect((await payments.read(ref)).status).toBe(expected);
  });

  it("gives the amount that the store asked for, when Stripe counts in larger steps", async () => {
    const opened = await payments.open({ ...REQUEST, amount: 5.123, currencyCode: "kwd" });
    expect(sent().amount).toBe("5130");
    expect(opened.amount).toBe(5.123);
    stripe.intents.get(opened.ref)!.amount = 9990;
    expect((await payments.read(opened.ref)).amount).toBe(9.99);
  });

  it("is not closed while the bank examines it: it could still be paid", async () => {
    const opened = await payments.open(REQUEST);
    stripe.intents.get(opened.ref)!.status = "processing";
    await expect(payments.cancel(opened)).rejects.toThrow("unexpected_state");
  });
});

describe("a saved card", () => {
  it("is charged while its customer is away, and asks them when they are there", async () => {
    await payments.open(HELD);
    expect(sent()).toMatchObject({
      ...{ payment_method: "pm_1", confirm: "true", off_session: "true", capture_method: "manual" },
      "automatic_payment_methods[allow_redirects]": "never",
    });
    await payments.open({ ...HELD, id: "pay_2", card: { id: "pm_1", isCustomerAway: false } });
    expect(sent()).not.toHaveProperty("off_session");
  });

  it("says why the bank refuses", async () => {
    stripe.answer = "decline";
    expect(await payments.open(HELD)).toMatchObject({
      ...{ ref: "pi_1", status: "WAITING", refusal: "insufficient_funds" },
    });
    answer(402, { error: { type: "card_error", code: "expired_card" } });
    await expect(payments.open(HELD)).rejects.toThrow(new PaymentRefusedError("expired_card"));
  });

  it("is a problem of the store, not of the card, when Stripe refuses the key", async () => {
    answer(401, { error: { type: "invalid_request_error" } });
    const failure = await payments.open(HELD).catch((error: unknown) => error);
    expect(failure).not.toBeInstanceOf(PaymentRefusedError);
    expect(String(failure)).not.toContain(KEYS.apiKey);
  });

  it("is told when the money that was held went back", async () => {
    const held = await payments.open(HELD);
    stripe.intents.get(held.ref)!.status = "canceled";
    expect((await payments.capture(held)).status).toBe("CANCELLED");
  });

  it("is described without anything that could pay, and forgotten twice", async () => {
    const { cards } = payments;
    const customer = { id: "cus_1", email: "ada@example.com", name: null };
    const ref = await cards.remember(customer);
    const { key } = stripe.requests.at(-1)!;
    expect(key).not.toContain("ada");
    await cards.remember({ ...customer, email: "ada@example.org" });
    expect(stripe.requests.at(-1)!.key).not.toBe(key);
    stripe.pay((await payments.open({ ...REQUEST, customerRef: ref, savesCard: true })).ref);
    expect(await cards.list(ref)).toEqual([
      { id: "pm_1", brand: "visa", last4: "4242", exp_month: 12, exp_year: 2030 },
    ]);
    await cards.remove(ref, "pm_1");
    const http = answer(400, { error: { type: "invalid_request_error" } });
    await cards.remove(ref, "pm_1");
    http.mockResolvedValueOnce(Response.json({ error: {} }, { status: 404 }));
    expect(await cards.list("cus_gone")).toEqual([]);
  });

  it("stays when Stripe does not forget it", async () => {
    stripe.pay((await payments.open({ ...HELD, card: null, savesCard: true })).ref);
    answer(500, {});
    await expect(payments.cards.remove("cus_1", "pm_1")).rejects.toThrow("500");
  });
});

describe("a refund", () => {
  const paid = { ref: "pi_1", captureRef: null, amount: 54.9, currencyCode: "eur" };

  it.each([
    ["Stripe refuses it", 400, { error: { code: "charge_already_refunded" } }, true],
    ["the bank fails", 200, { status: "failed" }, true],
    ["Stripe has too much to do", 429, { error: { code: "rate_limit" } }, false],
    ["the balance is empty", 400, { error: { code: "balance_insufficient" } }, false],
  ])("fails when %s", async (_name, status, body, isFinal) => {
    answer(status, body);
    const failure = await payments.refund(paid, 10, "key").catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect(failure instanceof PaymentRefusedError).toBe(isFinal);
  });
});

describe("a message", () => {
  const read = (type: string, object: object, ...how: [string?, number?]) => {
    const { rawBody, headers } = signed(
      { id: "evt_1", type, created: 1, data: { object } },
      ...how,
    );
    return payments.readWebhook(rawBody, headers);
  };

  it("says which payment changed, or that a refund came back", async () => {
    expect(await read("payment_intent.canceled", { id: "pi_1" })).toEqual({
      ...{ id: "evt_1", kind: "payment", ref: "pi_1" },
    });
    const refund = { payment_intent: "pi_1", amount: 500, currency: "jpy" };
    expect(await read("refund.failed", refund)).toEqual({
      ...{ id: "evt_1", kind: "refund-failed", ref: "pi_1", amount: 500 },
    });
    expect(await read("customer.created", { id: "cus_1" })).toMatchObject({ kind: "ignored" });
  });

  it("is refused with another signature, or when it is old", async () => {
    const intent = { id: "pi_1" };
    expect(await read("payment_intent.succeeded", intent, "whsec_other")).toBeNull();
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect(await read("payment_intent.succeeded", intent, KEYS.webhookSecret, old)).toBeNull();
  });

  it("leads to the dispute in the dashboard", () => {
    expect(payments.disputeUrl("dp_1")).toBe("https://dashboard.stripe.com/test/disputes/dp_1");
  });
});

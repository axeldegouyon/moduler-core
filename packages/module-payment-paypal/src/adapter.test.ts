import { PaymentRefusedError, type PaymentRequest } from "@moduler/sdk/service";
import { beforeEach, describe, expect, it } from "vitest";
import type { PayPalPayments } from "./adapter.ts";
import { PayPalError, toMoney } from "./client.ts";
import { FakePayPal, paymentsOf, signed } from "./paypal.test.fake.ts";

const REQUEST: PaymentRequest = {
  ...{ id: "pay_1", amount: 54.9, currencyCode: "eur", description: "Sample store", locale: "fr" },
  ...{ email: "ada@example.com", returnUrl: "https://example.com", customerRef: null },
  ...{ savesCard: false, card: null },
};

let paypal: FakePayPal;
let payments: PayPalPayments;
beforeEach(() => {
  paypal = new FakePayPal();
  payments = paymentsOf(paypal);
});
/** Opens a payment that its customer approves. */
const approved = async (over: Partial<PaymentRequest> = {}) => {
  const { ref } = await payments.open({ ...REQUEST, ...over });
  const order = paypal.orders.get(ref)!;
  order.status = "APPROVED";
  return { ref, order };
};

describe("a payment", () => {
  it("is an order of PayPal without personal data", async () => {
    const opened = await payments.open(REQUEST);
    expect(opened).toMatchObject({
      status: "WAITING",
      next: { kind: "form", data: { id: "PP1" } },
    });
    const { body, headers } = paypal.last("/orders");
    expect(JSON.parse(body)).toEqual({
      intent: "AUTHORIZE",
      purchase_units: [
        {
          ...{ reference_id: "54.9", custom_id: "pay_1", description: "Sample store" },
          amount: { currency_code: "EUR", value: "54.90" },
        },
      ],
    });
    expect(headers.get("paypal-request-id")).toBe("pay_1");
  });

  it("holds the money once the customer approves, then takes it", async () => {
    const { ref } = await approved();
    const held = await payments.read(ref);
    expect(held).toMatchObject({ status: "HELD", captureRef: null, next: null });
    const taken = await payments.capture(held);
    expect(taken).toMatchObject({ status: "PAID", captureRef: "C-PP1" });
    await payments.refund(taken, 10, "key-1");
    expect(JSON.parse(paypal.last("/captures/C-PP1/refund").body).amount.value).toBe("10.00");
    // What the store knew before the money was taken is enough.
    await payments.refund(held, 5, "key-2");
    expect(paypal.balance).toBe(39.9);
  });

  it.each([
    ["DENIED", "REFUSED"],
    ["VOIDED", "CANCELLED"],
    ["PENDING", "PENDING"],
  ])("whose authorization is %s is %s", async (authorization, status) => {
    paypal.answers.authorize = authorization;
    const { ref } = await approved();
    expect((await payments.read(ref)).status).toBe(status);
  });

  it("is over when the time to take the money has passed", async () => {
    const { ref, order } = await approved();
    const held = await payments.read(ref);
    order.authorization!.expiration_time = "2026-01-01T00:00:00Z";
    expect((await payments.capture(held)).status).toBe("CANCELLED");
  });

  it("waits for another card when PayPal cannot charge the first one", async () => {
    const { ref } = await approved();
    paypal.failure = { status: 422, issue: "INSTRUMENT_DECLINED" };
    expect(await payments.read(ref)).toMatchObject({
      ...{ status: "WAITING", refusal: "instrument_declined" },
      next: { kind: "form", data: { id: "PP1" } },
    });
    expect((await payments.read(ref)).status).toBe("HELD");
  });

  it("is read again when another request authorized it", async () => {
    const { ref } = await approved();
    paypal.failure = { status: 422, issue: "ORDER_ALREADY_AUTHORIZED" };
    await expect(payments.read(ref)).resolves.toMatchObject({ ref });
    paypal.failure = { status: 500, issue: "INTERNAL_SERVER_ERROR" };
    await expect(payments.read(ref)).rejects.toBeInstanceOf(PayPalError);
  });

  it.each([
    ["DECLINED", "refused"],
    ["PENDING", "PENDING"],
  ])("is not paid when its capture is %s", async (capture, expected) => {
    paypal.answers.capture = capture;
    const { ref } = await approved();
    const answer = payments.capture(await payments.read(ref));
    if (expected === "refused") await expect(answer).rejects.toThrow(PaymentRefusedError);
    else expect((await answer).status).toBe(expected);
    expect(paypal.balance).toBe(0);
  });

  it("is closed at PayPal, even when PayPal did it first", async () => {
    const { ref, order } = await approved();
    const held = await payments.read(ref);
    paypal.failure = { status: 422, issue: "PREVIOUSLY_VOIDED" };
    order.authorization!.status = "CREATED";
    await expect(payments.cancel(held)).rejects.toBeInstanceOf(PayPalError);
    expect((await payments.cancel(held)).status).toBe("CANCELLED");
    expect(order.authorization!.status).toBe("VOIDED");
    expect((await payments.cancel(held)).status).toBe("CANCELLED");
  });

  it("keeps the amount that the store asked for, in a currency without cents", async () => {
    const { ref } = await approved({ amount: 1795.5, currencyCode: "huf" });
    expect(paypal.orders.get(ref)!.unit.amount.value).toBe("1796");
    expect((await payments.read(ref)).amount).toBe(1795.5);
    paypal.orders.get(ref)!.unit.amount.value = "10";
    expect((await payments.read(ref)).amount).toBe(10);
  });

  it.each(["FAILED", "CANCELLED"])("is not given back when the refund is %s", async (refund) => {
    paypal.answers.refund = refund;
    const { ref } = await approved();
    const taken = await payments.capture(await payments.read(ref));
    await expect(payments.refund(taken, 10, "key")).rejects.toThrow(PaymentRefusedError);
  });
});

describe("the keys of the store", () => {
  it("get a new token when PayPal ends one early, once", async () => {
    await payments.open(REQUEST);
    paypal.ended = ["Bearer token-1"];
    await expect(payments.open(REQUEST)).resolves.toMatchObject({ ref: "PP1" });
    expect(paypal.last("/orders").headers.get("authorization")).toBe("Bearer token-2");
    paypal.ended = ["Bearer token-2", "Bearer token-3"];
    await expect(payments.open(REQUEST)).rejects.toMatchObject({ status: 401, retryable: true });
  });

  it("are named when PayPal refuses them", async () => {
    paypal.ended = ["all"];
    await expect(payments.open(REQUEST)).rejects.toMatchObject({ issue: "invalid_client" });
  });
});

describe("a message", () => {
  const read = (event_type: string, resource: object) => {
    const { rawBody, headers } = signed({ id: "WH-1", event_type, resource });
    return payments.readWebhook(rawBody, headers);
  };
  const up = (href: string) => ({ links: [{ rel: "up", href: `https://api.paypal.com${href}` }] });

  it.each([
    ["CHECKOUT.ORDER.APPROVED", { id: "PP1" }, "PP1"],
    ["PAYMENT.AUTHORIZATION.VOIDED", up("/v2/checkout/orders/PP1"), "PP1"],
    ["PAYMENT.CAPTURE.DECLINED", { id: "C1" }, "C1"],
  ])("%s says which payment changed", async (type, resource, ref) => {
    expect(await read(type, resource)).toEqual({ id: "WH-1", kind: "payment", ref });
  });

  it("says that a refund came back", async () => {
    const refund = { ...up("/v2/payments/captures/C1"), amount: toMoney(10, "eur") };
    expect(await read("PAYMENT.REFUND.FAILED", refund)).toEqual({
      ...{ id: "WH-1", kind: "refund-failed", ref: "C1", amount: 10 },
    });
  });

  it("is ignored when it is about something else", async () => {
    expect(await read("PAYMENT.AUTHORIZATION.CREATED", {})).toMatchObject({ kind: "ignored" });
    expect(await read("CUSTOMER.MERCHANT-INTEGRATION.CREATED", {})).toMatchObject({
      kind: "ignored",
    });
  });

  it("leads to the dispute at PayPal", () => {
    expect(payments.disputeUrl("PP-D-1")).toBe(
      "https://www.sandbox.paypal.com/resolutioncenter/PP-D-1",
    );
  });
});

it("tells which errors are worth another try", () => {
  const statuses = [0, 401, 409, 429, 503, 422];
  const retryable = statuses.filter((status) => new PayPalError(status, "X").retryable);
  expect(retryable).toEqual([0, 401, 409, 429, 503]);
});

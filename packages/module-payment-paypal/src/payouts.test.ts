import { PayoutRefusedError } from "@moduler/sdk/service";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PayPalError } from "./client.ts";
import { PayPalPayoutsGateway } from "./payouts.ts";

const payout = {
  payoutId: "payout_1",
  idempotencyKey: "key-1",
  amount: 12.5,
  currencyCode: "eur",
  account: "creator@example.com",
};

describe("PayPalPayoutsGateway", () => {
  const request = vi.fn();
  const verifyWebhook = vi.fn();
  const gateway = new PayPalPayoutsGateway({ request, verifyWebhook } as never, "WH-2");
  beforeEach(() => vi.resetAllMocks());
  const item = (transaction_status: string) => ({
    payout_item_id: "I1",
    payout_batch_id: "B1",
    transaction_status,
  });

  it("sends one item per payout, with a key that makes a retry harmless", async () => {
    request.mockResolvedValue({ batch_header: { payout_batch_id: "B1" } });
    expect(await gateway.send(payout)).toEqual({
      providerRef: "B1",
      result: { state: "PENDING" },
    });
    const [, , body, key] = request.mock.calls[0]!;
    expect(key).toBe("key-1");
    expect(body.sender_batch_header.sender_batch_id).toBe("key-1");
    expect(body.items).toEqual([
      expect.objectContaining({
        receiver: "creator@example.com",
        amount: { currency: "EUR", value: "12.50" },
        sender_item_id: "payout_1",
      }),
    ]);
  });

  it("tells a final refusal from an outage", async () => {
    request.mockRejectedValueOnce(new PayPalError(422, "RECEIVER_UNREGISTERED"));
    await expect(gateway.send(payout)).rejects.toBeInstanceOf(PayoutRefusedError);
    request.mockRejectedValueOnce(new PayPalError(503, "DOWN"));
    await expect(gateway.send(payout)).rejects.toBeInstanceOf(PayPalError);
  });

  it("finds the first batch again when PayPal refuses the same one twice", async () => {
    const link = "https://api-m.paypal.com/v1/payments/payouts/B1";
    request.mockRejectedValueOnce(new PayPalError(400, "USER_BUSINESS_ERROR", null, [link]));
    expect(await gateway.send(payout)).toEqual({ providerRef: "B1", result: { state: "PENDING" } });
    const help = "https://developer.paypal.com/docs/api/payments.payouts-batch/#errors";
    request.mockRejectedValueOnce(new PayPalError(400, "VALIDATION_ERROR", null, [help]));
    await expect(gateway.send(payout)).rejects.toBeInstanceOf(PayoutRefusedError);
  });

  it.each(["DENIED", "CANCELED"])("fails with a batch that is %s", async (batch_status) => {
    request.mockResolvedValue({ batch_header: { payout_batch_id: "B1", batch_status } });
    expect(await gateway.getStatus("B1")).toEqual({ state: "FAILED", reason: batch_status });
  });

  it("reads the webhook of a refused batch", async () => {
    verifyWebhook.mockResolvedValue(true);
    const read = (event_type: string) =>
      gateway.verifyWebhook(
        JSON.stringify({
          id: "WH-E1",
          event_type,
          resource: { batch_header: { payout_batch_id: "B1", batch_status: "DENIED" } },
        }),
        {},
      );
    expect(await read("PAYMENT.PAYOUTSBATCH.DENIED")).toEqual({
      externalEventId: "WH-E1",
      kind: "payout",
      providerRef: "B1",
      result: { state: "FAILED", reason: "DENIED" },
    });
    expect(await read("PAYMENT.PAYOUTSBATCH.SUCCESS")).toMatchObject({ kind: "ignored" });
  });

  it.each([
    ["SUCCESS", { state: "PAID" }],
    ["RETURNED", { state: "FAILED", reason: "RETURNED" }],
    ["ONHOLD", { state: "PENDING" }],
  ])("translates %s", async (status, expected) => {
    request.mockResolvedValue({ items: [item(status)] });
    expect(await gateway.getStatus("B1")).toEqual(expected);
  });

  it("cancels an unclaimed payout before its commissions are owed again", async () => {
    request.mockResolvedValueOnce({ items: [item("UNCLAIMED")] });
    request.mockResolvedValueOnce(item("RETURNED"));
    expect(await gateway.getStatus("B1")).toEqual({ state: "FAILED", reason: "UNCLAIMED" });
    expect(request).toHaveBeenLastCalledWith("POST", "/v1/payments/payouts-item/I1/cancel");
  });

  it("ignores a webhook PayPal did not send", async () => {
    verifyWebhook.mockResolvedValue(false);
    expect(await gateway.verifyWebhook("{}", {})).toBeNull();
  });
});

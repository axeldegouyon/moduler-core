import { createHmac } from "node:crypto";
import { PayoutRefusedError } from "@moduler/sdk/service";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StripeClient } from "./client.ts";
import { StripeConnectGateway } from "./payouts.ts";

const payout = {
  payoutId: "payout_1",
  idempotencyKey: "key-1",
  amount: 12.5,
  currencyCode: "eur",
  account: "creator@example.com",
};

describe("StripeConnectGateway", () => {
  const http = vi.fn();
  const gateway = new StripeConnectGateway(
    new StripeClient("sk_test_sample", http),
    "whsec_sample",
  );
  beforeEach(() => vi.resetAllMocks());
  const answer = (body: object, status = 200) =>
    http.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
  const sent = (index = 0) => ({
    url: http.mock.calls[index]![0] as string,
    headers: http.mock.calls[index]![1].headers as Record<string, string>,
    form: Object.fromEntries(new URLSearchParams(http.mock.calls[index]![1].body)),
  });
  const sign = (body: string, timestamp = Math.floor(Date.now() / 1000)) =>
    `t=${timestamp},v1=${createHmac("sha256", "whsec_sample").update(`${timestamp}.${body}`).digest("hex")}`;

  it("transfers the amount in cents, once", async () => {
    answer({ id: "tr_1" });
    expect(await gateway.send({ ...payout, account: "acct_1" })).toEqual({
      providerRef: "tr_1",
      result: { state: "PAID" },
    });
    expect(sent().headers["idempotency-key"]).toBe("key-1");
    expect(sent().form).toEqual({
      amount: "1250",
      currency: "eur",
      destination: "acct_1",
      "metadata[payout_id]": "payout_1",
    });
  });

  it.each([
    [400, "balance_insufficient", false],
    [500, "api_error", false],
    [400, "account_invalid", true],
  ])("treats %s %s as final: %s", async (status, code, final) => {
    answer({ error: { code } }, status);
    const failure = await gateway.send(payout).catch((error: unknown) => error);
    expect(failure instanceof PayoutRefusedError).toBe(final);
  });

  it("opens Stripe's own onboarding until the account can be paid", async () => {
    answer({ id: "acct_1", payouts_enabled: false });
    answer({ url: "https://connect.stripe.com/setup/1" });
    const affiliate = { id: "aff_1", email: "creator@example.com", account: null };
    expect(await gateway.onboard(affiliate, "https://store.example.com/en/affiliates")).toEqual({
      account: "acct_1",
      ready: false,
      url: "https://connect.stripe.com/setup/1",
    });
    const again = { ...affiliate, account: "acct_1" };
    answer({ id: "acct_1", payouts_enabled: true, capabilities: { transfers: "pending" } });
    answer({ url: "https://connect.stripe.com/setup/2" });
    expect((await gateway.onboard(again, "https://store.example.com")).ready).toBe(false);
    answer({ id: "acct_1", payouts_enabled: true, capabilities: { transfers: "active" } });
    expect(await gateway.onboard(again, "https://store.example.com")).toEqual({
      account: "acct_1",
      ready: true,
      url: null,
    });
  });

  it("learns when an affiliate can be paid, from Stripe only", async () => {
    const event = (payouts_enabled: boolean) =>
      JSON.stringify({
        ...{ id: "evt_2", type: "account.updated" },
        data: {
          object: { id: "acct_1", payouts_enabled, capabilities: { transfers: "active" } },
        },
      });
    const read = (body: string, signature = sign(body)) =>
      gateway.verifyWebhook(body, { "stripe-signature": signature });
    const said = { externalEventId: "evt_2", kind: "account", account: "acct_1" };
    expect(await read(event(true))).toEqual({ ...said, ready: true });
    expect(await read(event(false))).toEqual({ ...said, ready: false });
    expect(await read(event(true), sign(event(false)))).toBeNull();
  });

  it("reads signed webhooks only, and recent ones", async () => {
    const body = JSON.stringify({
      id: "evt_1",
      type: "transfer.reversed",
      data: { object: { id: "tr_1", reversed: true } },
    });
    expect(await gateway.verifyWebhook(body, { "stripe-signature": sign(body) })).toEqual({
      externalEventId: "evt_1",
      kind: "payout",
      providerRef: "tr_1",
      result: { state: "FAILED", reason: "REVERSED" },
    });
    const partial = body.replace('"reversed":true', '"reversed":false');
    expect(await gateway.verifyWebhook(partial, { "stripe-signature": sign(partial) })).toEqual({
      externalEventId: "evt_1",
      kind: "ignored",
    });
    const old = Math.floor(Date.now() / 1000) - 3600;
    for (const header of [undefined, "t=1", sign("other"), sign(body, old)]) {
      expect(await gateway.verifyWebhook(body, { "stripe-signature": header })).toBeNull();
    }
  });
});

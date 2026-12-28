import { createHmac } from "node:crypto";
import {
  disputeContract,
  type PayoutHarness,
  payoutContract,
  type ProviderMessage,
} from "@moduler/payment-testkit";
import { describe, it } from "vitest";
import { StripeDisputes } from "./disputes.ts";
import { StripeConnectGateway } from "./payouts.ts";

const keys = { apiKey: "sk_test_sample", webhookSecret: "whsec_sample" };
const now = Math.floor(Date.now() / 1000);
const sign = (event: object): ProviderMessage => {
  const rawBody = JSON.stringify(event);
  const mac = createHmac("sha256", keys.webhookSecret).update(`${now}.${rawBody}`).digest("hex");
  return { rawBody, headers: { "stripe-signature": `t=${now},v1=${mac}` } };
};

describe("the disputes of Stripe", () => {
  const dispute = {
    ...{ id: "dp_1", amount: 5490, currency: "eur", payment_intent: "pi_1" },
    ...{ reason: "fraudulent", status: "needs_response", created: now },
    evidence_details: { due_by: now + 86_400 },
  };
  const harness = () => ({
    disputes: new StripeDisputes(keys),
    sign: () =>
      sign({
        ...{ id: "evt_1", type: "charge.dispute.created", created: now },
        data: { object: dispute },
      }),
    expected: { paymentRef: "pi_1", amount: 54.9, currencyCode: "eur" },
  });
  for (const { name, run } of disputeContract(harness)) it(name, run);
});

/** Stands for Stripe Connect: a key that comes back gives the first transfer again. */
function payoutHarness(): PayoutHarness {
  const transfers = new Map<string, { id: string; amount: number }>();
  let isRefusing = false;
  const http = async (url: unknown, init: RequestInit = {}) => {
    const path = new URL(String(url)).pathname;
    if (path.startsWith("/v1/accounts/")) {
      const capabilities = { transfers: "active" };
      return Response.json({ id: "acct_1", payouts_enabled: true, capabilities });
    }
    if (init.method === "GET") return Response.json({ reversed: false });
    if (isRefusing) return Response.json({ error: { code: "account_invalid" } }, { status: 400 });
    const key = new Headers(init.headers).get("idempotency-key")!;
    const amount = Number(new URLSearchParams(String(init.body)).get("amount"));
    const transfer = transfers.get(key) ?? { id: `tr_${transfers.size + 1}`, amount };
    transfers.set(key, transfer);
    return Response.json(transfer);
  };
  return {
    payouts: new StripeConnectGateway(keys, http),
    account: "acct_1",
    sent: () => [...transfers.values()].reduce((sum, { amount }) => sum + amount, 0) / 100,
    sign: (id) =>
      sign({ id: "evt_2", type: "transfer.reversed", data: { object: { id, reversed: true } } }),
    refuse: () => {
      isRefusing = true;
    },
  };
}

describe("the payouts of Stripe", () => {
  for (const { name, run } of payoutContract(payoutHarness)) it(name, run);
});

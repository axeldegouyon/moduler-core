import {
  cardContract,
  disputeContract,
  paymentContract,
  type PayoutHarness,
  payoutContract,
} from "@moduler/payment-testkit";
import { describe, it } from "vitest";
import { StripePayments } from "./adapter.ts";
import { StripeClient } from "./client.ts";
import { StripeConnectGateway } from "./payouts.ts";
import { FakeStripe, KEYS, signed } from "./stripe.test.fake.ts";

const now = Math.floor(Date.now() / 1000);
const build = (stripe: FakeStripe) =>
  new StripePayments(new StripeClient(KEYS.apiKey, stripe.http), { ...KEYS, isTest: true });

const harness = () => {
  const stripe = new FakeStripe();
  return {
    adapter: build(stripe),
    approve: ({ ref }: { ref: string }) => stripe.pay(ref),
    balance: () => stripe.balance / 100,
    sign: ({ ref: id }: { ref: string }) =>
      signed({
        id: "evt_1",
        type: "payment_intent.succeeded",
        created: now,
        data: { object: { id } },
      }),
    refuse: () => {
      stripe.isDown = true;
    },
    answer: (kind: "decline" | "confirm") => {
      stripe.answer = kind;
    },
  };
};

describe("the payments of Stripe", () => {
  for (const { name, run } of paymentContract(harness)) it(name, run);
});

describe("the cards that Stripe keeps", () => {
  for (const { name, run } of cardContract(harness)) it(name, run);
});

describe("the disputes of Stripe", () => {
  const dispute = {
    ...{ id: "dp_1", amount: 5490, currency: "eur", payment_intent: "pi_1" },
    ...{ reason: "fraudulent", status: "needs_response", created: now },
    evidence_details: { due_by: now + 86_400 },
  };
  const contested = () => ({
    adapter: build(new FakeStripe()),
    sign: () =>
      signed({
        ...{ id: "evt_1", type: "charge.dispute.created", created: now },
        data: { object: dispute },
      }),
    expected: { paymentRef: "pi_1", amount: 54.9, currencyCode: "eur" },
  });
  for (const { name, run } of disputeContract(contested)) it(name, run);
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
    payouts: new StripeConnectGateway(new StripeClient(KEYS.apiKey, http), KEYS.webhookSecret),
    account: "acct_1",
    sent: () => [...transfers.values()].reduce((sum, { amount }) => sum + amount, 0) / 100,
    sign: (id) =>
      signed({ id: "evt_2", type: "transfer.reversed", data: { object: { id, reversed: true } } }),
    refuse: () => {
      isRefusing = true;
    },
  };
}

describe("the payouts of Stripe", () => {
  for (const { name, run } of payoutContract(payoutHarness)) it(name, run);
});

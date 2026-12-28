import { sampleContext } from "@moduler/config/testing";
import paymentSandbox from "@moduler/module-payment-sandbox";
import createSandbox, {
  SandboxDisputes,
  SandboxPaymentProvider,
  SandboxPayouts,
} from "@moduler/module-payment-sandbox/server";
import { describe, expect, it, vi } from "vitest";
import {
  disputeContract,
  paymentContract,
  type PaymentHarness,
  payoutContract,
  type PayoutHarness,
} from "./contract.js";

const harness = () => {
  const provider = new SandboxPaymentProvider({}, { answer: "accept" });
  return {
    provider,
    balance: () => [...provider.movements.values()].reduce((sum, amount) => sum + amount, 0),
    refuse: () => {
      provider.isDown = true;
    },
  };
};

describe("the payment sandbox", () => {
  for (const { name, run } of paymentContract(harness)) it(name, run);

  it("declines every payment when it is told to", async () => {
    const provider = new SandboxPaymentProvider({}, { answer: "decline" });
    const { data } = await provider.initiatePayment({ amount: 10, currency_code: "eur" });
    expect((await provider.authorizePayment({ data })).status).toBe("error");
  });

  it("gives nothing back before it was paid", async () => {
    const provider = new SandboxPaymentProvider({}, { answer: "accept" });
    const { data } = await provider.initiatePayment({ amount: 10, currency_code: "eur" });
    await expect(provider.refundPayment({ data, amount: 5 })).rejects.toThrow("nothing was paid");
  });
});

describe("the disputes of the sandbox", () => {
  const harness = () => {
    const disputes = new SandboxDisputes("secret");
    const dispute = { paymentId: "sandbox_1", amount: 54.9, currency: "eur" };
    return {
      disputes,
      sign: () => disputes.sign({ ...dispute, status: "OPEN" }),
      expected: { paymentRef: "sandbox_1", amount: 54.9, currencyCode: "eur" },
    };
  };
  for (const { name, run } of disputeContract(harness)) it(name, run);

  it("start once a payment is taken, when customers contest", async () => {
    const contest = vi.fn();
    const provider = new SandboxPaymentProvider({}, { answer: "contest", contest });
    const { data } = await provider.initiatePayment({ amount: 10, currency_code: "EUR" });
    const authorized = await provider.authorizePayment({ data });
    expect(authorized.status).toBe("authorized");
    expect(contest).not.toHaveBeenCalled();
    await provider.capturePayment({ data: authorized.data });
    expect(contest).toHaveBeenCalledWith(expect.objectContaining({ amount: 10, currency: "eur" }));
  });
});

it("tells the store by itself that a payment is contested", async () => {
  vi.useFakeTimers();
  const http = vi.fn(
    async (_url: string, _init: { headers: object; body: string }) => new Response(),
  );
  vi.stubGlobal("fetch", http);
  const context = sampleContext(paymentSandbox, { settings: { answer: "contest" } });
  const { createProvider, disputes } = createSandbox(context as never);
  const provider = createProvider({}) as SandboxPaymentProvider;
  const { data } = await provider.initiatePayment({ amount: 10, currency_code: "eur" });
  await provider.capturePayment({ data });
  await vi.runAllTimersAsync();
  const [url, { body, headers }] = http.mock.calls[0]!;
  expect(url).toBe("http://localhost:9000/hooks/payment/sandbox_sandbox");
  const webhook = await disputes!.read(body, headers as Record<string, string>);
  expect(webhook).toMatchObject({ paymentRef: data!.id, report: { amount: 10, status: "OPEN" } });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const payoutHarness = (): PayoutHarness => {
  const accepting = new SandboxPayouts({ secret: "secret", isRefused: false });
  const harness: PayoutHarness = {
    payouts: accepting,
    account: "partner@example.com",
    sent: () => [...accepting.sent.values()].reduce((sum, amount) => sum + amount, 0),
    sign: (providerRef) => accepting.sign(providerRef, { state: "PAID" }),
    refuse: () => {
      harness.payouts = new SandboxPayouts({ secret: "secret", isRefused: true });
    },
  };
  return harness;
};
describe("the payouts of the sandbox", () => {
  for (const { name, run } of payoutContract(payoutHarness)) it(name, run);
});

describe("the contract", () => {
  it("catches a provider that takes the money twice", async () => {
    const twice = (): PaymentHarness => {
      const base = harness();
      const capture = base.provider.capturePayment.bind(base.provider);
      base.provider.capturePayment = (input) =>
        capture({ data: { ...input.data, id: crypto.randomUUID() } });
      return base;
    };
    const check = paymentContract(twice).find(({ name }) => name.includes("once, even"))!;
    await expect(check.run()).rejects.toThrow();
  });
});

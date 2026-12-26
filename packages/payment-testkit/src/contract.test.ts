import { SandboxPaymentProvider } from "@modulerjs/module-payment-sandbox/provider";
import { describe, expect, it } from "vitest";
import { paymentContract, type PaymentHarness } from "./contract.js";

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

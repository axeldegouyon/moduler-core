import { sampleContext } from "@moduler/config/testing";
import paymentSandbox from "@moduler/module-payment-sandbox";
import createSandbox, {
  type SandboxAnswer,
  SandboxPayments,
} from "@moduler/module-payment-sandbox/server";
import { describe, expect, it, vi } from "vitest";
import {
  type CardHarness,
  cardContract,
  disputeContract,
  paymentContract,
  type PaymentHarness,
  payoutContract,
  type PayoutHarness,
} from "./contract.js";

const sandbox = (answer: SandboxAnswer = "accept", contest?: () => void) =>
  new SandboxPayments({ answer, secret: "secret", ...(contest && { contest }) });
const balanceOf = ({ movements }: SandboxPayments) =>
  [...movements.values()].reduce((sum, amount) => sum + amount, 0);

const harness = () => {
  const adapter = sandbox();
  return {
    adapter,
    balance: () => balanceOf(adapter),
    sign: ({ ref }: { ref: string }) => adapter.sign({ type: "payment", ref }),
    refuse: () => {
      adapter.isDown = true;
    },
  };
};
const REQUEST = {
  ...{ id: "pay_1", amount: 10, currencyCode: "eur", description: "", locale: "en" },
  ...{ email: null, returnUrl: "", customerRef: null, savesCard: false, card: null },
};

describe("the payment sandbox", () => {
  for (const { name, run } of paymentContract(harness)) it(name, run);

  it("declines every payment when it is told to", async () => {
    const opened = await sandbox("decline").open(REQUEST);
    expect(opened).toMatchObject({ status: "REFUSED", refusal: "card_declined", next: null });
  });

  it("knows its payments after a restart", async () => {
    const { ref } = await sandbox().open(REQUEST);
    expect(await sandbox().read(ref)).toMatchObject({
      ...{ ref, status: "HELD", amount: 10, currencyCode: "eur" },
    });
  });
});

describe("the cards of the sandbox", () => {
  const harness = (): CardHarness => {
    const adapter = sandbox();
    return {
      adapter,
      balance: () => balanceOf(adapter),
      answer: (kind) => {
        adapter.answer = kind;
      },
    };
  };
  for (const { name, run } of cardContract(harness)) it(name, run);
});

describe("the disputes of the sandbox", () => {
  const harness = () => {
    const adapter = sandbox();
    const dispute = { ref: "pay_1|54.9|eur", amount: 54.9, currencyCode: "eur" };
    const { ref: paymentRef, ...amounts } = dispute;
    return {
      adapter,
      sign: () => adapter.signDispute({ ...dispute, status: "OPEN" }),
      expected: { paymentRef, ...amounts },
    };
  };
  for (const { name, run } of disputeContract(harness)) it(name, run);

  it("tell the store by themselves, once a payment is taken", async () => {
    vi.useFakeTimers();
    const http = vi.fn(
      async (_url: string, _init: { headers: object; body: string }) => new Response(),
    );
    vi.stubGlobal("fetch", http);
    const context = sampleContext(paymentSandbox, { settings: { answer: "contest" } });
    const adapter = createSandbox(context as never);
    const opened = await adapter.open(REQUEST);
    await vi.runAllTimersAsync();
    expect(http).not.toHaveBeenCalled();
    await adapter.capture(opened, "key");
    await vi.runAllTimersAsync();
    const [url, { body, headers }] = http.mock.calls[0]!;
    expect(url).toBe("http://localhost:9000/hooks/payment/sandbox");
    expect(await adapter.readWebhook(body, headers as Record<string, string>)).toMatchObject({
      dispute: { paymentRef: opened.ref, amount: 10, status: "OPEN" },
    });
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});

describe("the payouts of the sandbox", () => {
  const harness = (): PayoutHarness => {
    const { payouts } = sandbox();
    const harness: PayoutHarness = {
      payouts,
      account: "partner@example.com",
      sent: () => [...payouts.sent.values()].reduce((sum, amount) => sum + amount, 0),
      sign: (providerRef) => payouts.sign(providerRef, { state: "PAID" }),
      refuse: () => {
        harness.payouts = sandbox("decline").payouts;
      },
    };
    return harness;
  };
  for (const { name, run } of payoutContract(harness)) it(name, run);
});

describe("the contract", () => {
  it("catches a module that takes the money twice", async () => {
    const twice = (): PaymentHarness => {
      const base = harness();
      let captures = 0;
      base.adapter.capture = async (payment) => {
        base.adapter.movements.set(`capture:${(captures += 1)}`, payment.amount);
        return { ...(await base.adapter.read(payment.ref)), status: "PAID" };
      };
      return base;
    };
    const check = paymentContract(twice).find(({ name }) => name.includes("once, even"))!;
    await expect(check.run()).rejects.toThrow();
  });
});

import assert from "node:assert/strict";
import type { IPaymentProvider, ProviderWebhookPayload } from "@medusajs/framework/types";
import { type ContractCase, contractOf } from "@modulerjs/config/contract";

export type { ContractCase } from "@modulerjs/config/contract";

type Data = Record<string, unknown>;

/** What the tests of a payment provider provide so that the contract can exercise it. */
export interface PaymentHarness {
  provider: IPaymentProvider;
  /** Approve a payment as the customer does. Left out when paying needs no approval. */
  approve?(data: Data): void | Promise<void>;
  /** @returns The money that the store has, after the captures and the refunds. */
  balance(): number;
  /**
   * Build the message of the provider that says that a payment was authorized. Left out for a
   * provider that sends none.
   */
  signWebhook?(sessionId: string, amount: number): ProviderWebhookPayload["payload"];
  /** Make the provider refuse every request from now on. */
  refuse(): void;
}

const SESSION = "payses_1";
const AMOUNT = 54.9;

/**
 * List the checks the Medusa payment provider of every integration must pass, for any runner:
 *
 *     for (const { name, run } of paymentContract(createHarness)) it(name, run);
 *
 * @param createHarness Builds a fresh provider and what stands for its service.
 * @returns The cases, each failing with an assertion error.
 */
export function paymentContract(
  createHarness: () => PaymentHarness | Promise<PaymentHarness>,
): ContractCase[] {
  const contract = contractOf(createHarness);

  const initiate = async ({ provider }: PaymentHarness): Promise<Data> => {
    const { id, data } = await provider.initiatePayment({
      amount: AMOUNT,
      currency_code: "eur",
      data: { session_id: SESSION },
      context: { idempotency_key: "contract-payment" },
    });
    assert.ok(id, "the payment has no id");
    assert.ok(data, "the payment has no data");
    return data;
  };
  const authorize = async (harness: PaymentHarness, started?: Data): Promise<Data> => {
    const data = started ?? (await initiate(harness));
    await harness.approve?.(data);
    const authorized = await harness.provider.authorizePayment({ data });
    assert.equal(authorized.status, "authorized");
    return authorized.data!;
  };
  const statusOf = async ({ provider }: PaymentHarness, data: Data) =>
    (await provider.getPaymentStatus({ data })).status;

  return [
    contract("takes no money before the customer pays", async (harness) => {
      const data = await initiate(harness);
      assert.ok(!["authorized", "captured"].includes(await statusOf(harness, data)));
      if (harness.approve) {
        const { status } = await harness.provider.authorizePayment({ data });
        assert.ok(!["authorized", "captured"].includes(status), "authorized without the customer");
      }
      assert.equal(harness.balance(), 0);
    }),

    contract("takes the money once, even when it is asked again", async (harness) => {
      const data = await authorize(harness);
      assert.equal(harness.balance(), 0, "the money is taken with the capture");
      const captured = await harness.provider.capturePayment({ data });
      // Medusa asks again with what it knew when the first answer was lost.
      await harness.provider.capturePayment({ data });
      assert.equal(harness.balance(), AMOUNT);
      assert.equal(await statusOf(harness, captured.data!), "captured");
    }),

    contract("takes the amount of a cart that changed", async (harness) => {
      const started = await initiate(harness);
      const { data } = await harness.provider.updatePayment({
        data: started,
        amount: 12.5,
        currency_code: "eur",
      });
      await harness.provider.capturePayment({ data: await authorize(harness, data) });
      assert.equal(harness.balance(), 12.5);
    }),

    contract("gives a part of the money back, once", async (harness) => {
      const data = await authorize(harness);
      const captured = await harness.provider.capturePayment({ data });
      const refund = {
        data: captured.data!,
        amount: 10,
        context: { idempotency_key: "contract-refund" },
      };
      await harness.provider.refundPayment(refund);
      await harness.provider.refundPayment(refund);
      assert.equal(Math.round(harness.balance() * 100), Math.round((AMOUNT - 10) * 100));
    }),

    contract(
      "cancels a payment that was not taken, and accepts to do it again",
      async (harness) => {
        const data = await authorize(harness);
        const cancelled = await harness.provider.cancelPayment({ data });
        await harness.provider.cancelPayment({ data: cancelled.data! });
        assert.equal(harness.balance(), 0);
        assert.equal(await statusOf(harness, cancelled.data!), "canceled");
      },
    ),

    contract("believes only the messages its provider signed", async (harness) => {
      const { provider, signWebhook } = harness;
      const forged = { data: {}, rawData: "{}", headers: {} };
      const answer = await provider.getWebhookActionAndData(forged).catch(() => null);
      assert.ok(!answer || answer.action === "not_supported", "a forged message was believed");
      if (!signWebhook) return;
      const signed = signWebhook(SESSION, AMOUNT);
      const { action, data } = await provider.getWebhookActionAndData(signed);
      assert.equal(action, "authorized");
      assert.equal(data?.session_id, SESSION);
      assert.equal(Number(data?.amount), AMOUNT);
      const altered = { ...signed, rawData: `${signed.rawData.toString()} ` };
      await assert.rejects(provider.getWebhookActionAndData(altered), "accepted when altered");
    }),

    contract("fails when the provider refuses, instead of pretending", async (harness) => {
      const data = await authorize(harness);
      harness.refuse();
      await assert.rejects(harness.provider.capturePayment({ data }));
      await assert.rejects(initiate(harness));
    }),
  ];
}

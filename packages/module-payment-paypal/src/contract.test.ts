import {
  disputeContract,
  paymentContract,
  type PayoutHarness,
  payoutContract,
} from "@moduler/tests/contracts";
import { describe, it } from "vitest";
import { PayPalError } from "./client.ts";
import { FakePayPal, paymentsOf, signed } from "./paypal.test.fake.ts";
import { PayPalPayoutsGateway } from "./payouts.ts";

describe("the payments of PayPal", () => {
  const harness = () => {
    const paypal = new FakePayPal();
    return {
      adapter: paymentsOf(paypal),
      approve: ({ ref }: { ref: string }) => {
        const order = paypal.orders.get(ref)!;
        if (order.status === "CREATED") order.status = "APPROVED";
      },
      balance: () => paypal.balance,
      sign: ({ ref: order_id }: { ref: string }) =>
        signed({
          ...{ id: "WH-1", event_type: "PAYMENT.AUTHORIZATION.CREATED" },
          resource: { id: "A1", supplementary_data: { related_ids: { order_id } } },
        }),
      refuse: () => {
        paypal.isDown = true;
      },
    };
  };
  for (const { name, run } of paymentContract(harness)) it(name, run);
});

describe("the disputes of PayPal", () => {
  const event = {
    ...{ id: "WH-1", event_type: "CUSTOMER.DISPUTE.CREATED", create_time: "2026-05-01T10:00:00Z" },
    resource: {
      ...{ dispute_id: "PP-D-1", create_time: "2026-05-01T09:00:00Z", status: "OPEN" },
      dispute_amount: { currency_code: "EUR", value: "54.90" },
      disputed_transactions: [{ seller_transaction_id: "CAPTURE-1" }],
    },
  };
  const harness = () => ({
    adapter: paymentsOf(new FakePayPal()),
    sign: () => signed(event),
    expected: { paymentRef: "CAPTURE-1", amount: 54.9, currencyCode: "eur" },
  });
  for (const { name, run } of disputeContract(harness)) it(name, run);
});

/** Stands for PayPal Payouts, which refuses a batch that it already has and names the first one. */
function payoutHarness(): PayoutHarness {
  const batches = new Map<string, number>();
  let isRefusing = false;
  const request = async (method: string, _path: string, body?: unknown) => {
    if (method === "GET") return { batch_header: { batch_status: "PENDING" } };
    if (isRefusing) throw new PayPalError(422, "RECEIVER_UNREGISTERED");
    const { sender_batch_header, items } = body as {
      sender_batch_header: { sender_batch_id: string };
      items: { amount: { value: string } }[];
    };
    const id = sender_batch_header.sender_batch_id;
    if (batches.has(id)) {
      const link = `https://api-m.paypal.com/v1/payments/payouts/B-${id}`;
      throw new PayPalError(400, "USER_BUSINESS_ERROR", null, [link]);
    }
    batches.set(id, Number(items[0]!.amount.value));
    return { batch_header: { payout_batch_id: `B-${id}` } };
  };
  /** PayPal is asked whether it signed a message; the test signs the bytes of the body. */
  const verifyWebhook = async (
    _webhookId: string,
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ) =>
    headers["paypal-transmission-sig"] ===
      signed(JSON.parse(rawBody)).headers["paypal-transmission-sig"] &&
    rawBody === JSON.stringify(JSON.parse(rawBody));
  return {
    payouts: new PayPalPayoutsGateway({ request, verifyWebhook } as never, "WH2"),
    account: "partner@example.com",
    sent: () => [...batches.values()].reduce((sum, amount) => sum + amount, 0),
    sign: (payout_batch_id) =>
      signed({
        ...{ id: "WH-2", event_type: "PAYMENT.PAYOUTS-ITEM.SUCCEEDED" },
        resource: { payout_batch_id, transaction_status: "SUCCESS" },
      }),
    refuse: () => {
      isRefusing = true;
    },
  };
}

describe("the payouts of PayPal", () => {
  for (const { name, run } of payoutContract(payoutHarness)) it(name, run);
});

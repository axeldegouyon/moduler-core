import { createHash } from "node:crypto";
import {
  disputeContract,
  paymentContract,
  type PayoutHarness,
  payoutContract,
  type ProviderMessage,
} from "@moduler/payment-testkit";
import { describe, it } from "vitest";
import { PayPalError } from "./client.ts";
import { PayPalDisputes } from "./disputes.ts";
import { PayPalPayoutsGateway } from "./payouts.ts";
import { PayPalProviderService } from "./service.ts";

/** The signature covers the exact bytes of the message. */
const signatureOf = (rawBody: string) => createHash("sha256").update(rawBody).digest("hex");

interface Order {
  status: string;
  amount: number;
  session?: string;
  isVoid?: boolean;
}

/** A PayPal that keeps one order and its money, and answers a repeated request once. */
class FakePayPal {
  order: Order = { status: "CREATED", amount: 0 };
  balance = 0;
  isDown = false;
  readonly #answers = new Map<string, object>();

  http: typeof fetch = async (input, init) => {
    if (this.isDown) return new Response(null, { status: 503 });
    const { pathname } = new URL(String(input));
    if (pathname === "/v1/oauth2/token") {
      return Response.json({ access_token: "token", expires_in: 3600 });
    }
    const text = String(init!.body ?? "");
    const key = (init!.headers as Record<string, string>)["paypal-request-id"];
    const known = key && this.#answers.get(key);
    const answer = known || this.#answer(init!.method!, pathname, text);
    if (key) this.#answers.set(key, answer);
    return Response.json(answer);
  };

  #answer(method: string, path: string, text: string): object {
    const body = text ? JSON.parse(text) : {};
    if (path.endsWith("/verify-webhook-signature")) {
      const rawEvent = text.slice(text.indexOf('"webhook_event":') + 16, -1);
      const isSigned = body.transmission_sig === signatureOf(rawEvent);
      return { verification_status: isSigned ? "SUCCESS" : "FAILURE" };
    }
    if (method === "PATCH") {
      this.order.amount = Number(body[0].value.value);
      return {};
    }
    if (path === "/v2/checkout/orders") {
      const [unit] = body.purchase_units;
      this.order.amount = Number(unit.amount.value);
      this.order.session = unit.custom_id;
    }
    if (path.endsWith("/authorize")) this.order.status = "COMPLETED";
    if (path.endsWith("/void")) this.order.isVoid = true;
    if (path.endsWith("/capture")) {
      this.balance += this.order.amount;
      return { id: "C1", status: "COMPLETED" };
    }
    if (path.endsWith("/refund")) {
      this.balance -= Number(body.amount.value);
      return { id: "R1", status: "COMPLETED" };
    }
    if (path === "/v2/payments/captures/C1") return { amount: { currency_code: "EUR" } };
    const authorization = { id: "A1", status: this.order.isVoid ? "VOIDED" : "CREATED" };
    return {
      id: "PP1",
      status: this.order.status,
      ...(this.order.status === "COMPLETED" && {
        purchase_units: [{ payments: { authorizations: [authorization] } }],
      }),
    };
  }
}

describe("PayPalProviderService", () => {
  const contract = paymentContract(() => {
    const paypal = new FakePayPal();
    const options = {
      clientId: "client",
      clientSecret: "secret",
      environment: "sandbox" as const,
      webhookId: "WH1",
    };
    return {
      provider: new PayPalProviderService({}, options, paypal.http),
      approve: () => {
        paypal.order.status = "APPROVED";
      },
      balance: () => paypal.balance,
      signWebhook: (session, amount) => {
        const data = {
          event_type: "PAYMENT.AUTHORIZATION.CREATED",
          resource: { custom_id: session, amount: { value: amount.toFixed(2) } },
        };
        const rawData = JSON.stringify(data);
        return {
          data,
          rawData,
          headers: {
            "paypal-auth-algo": "SHA256withRSA",
            "paypal-cert-url": "https://api.paypal.com/cert",
            "paypal-transmission-id": "1",
            "paypal-transmission-sig": signatureOf(rawData),
            "paypal-transmission-time": "2026-01-05T10:00:00Z",
          },
        };
      },
      refuse: () => {
        paypal.isDown = true;
      },
    };
  });
  for (const { name, run } of contract) it(name, run);
});

/** PayPal is asked whether it signed a message; the test signs the bytes of the body. */
const verifyWebhook = async (
  _webhookId: string,
  rawBody: string,
  headers: Readonly<Record<string, unknown>>,
) => headers["paypal-transmission-sig"] === signatureOf(rawBody);
const sign = (event: object): ProviderMessage => {
  const rawBody = JSON.stringify(event);
  return { rawBody, headers: { "paypal-transmission-sig": signatureOf(rawBody) } };
};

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
    disputes: new PayPalDisputes(
      { verifyWebhook },
      { webhookId: "WH1", environment: "sandbox" as const },
    ),
    sign: () => sign(event),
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
  return {
    payouts: new PayPalPayoutsGateway({ request, verifyWebhook } as never, "WH2"),
    account: "partner@example.com",
    sent: () => [...batches.values()].reduce((sum, amount) => sum + amount, 0),
    sign: (payout_batch_id) =>
      sign({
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

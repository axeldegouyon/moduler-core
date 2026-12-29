import { createHash } from "node:crypto";
import { PayPalPayments } from "./adapter.ts";
import { PayPalClient } from "./client.ts";

/** The signature covers the exact bytes of the message. */
const signatureOf = (rawBody: string) => createHash("sha256").update(rawBody).digest("hex");

/** @param event An event of PayPal. @returns The message, signed. */
export function signed(event: object): { rawBody: string; headers: Record<string, string> } {
  const rawBody = JSON.stringify(event);
  return {
    rawBody,
    headers: {
      "paypal-auth-algo": "SHA256withRSA",
      "paypal-cert-url": "https://api.paypal.com/cert",
      "paypal-transmission-id": "1",
      "paypal-transmission-sig": signatureOf(rawBody),
      "paypal-transmission-time": "2026-01-05T10:00:00Z",
    },
  };
}

interface Order {
  id: string;
  status: string;
  unit: { reference_id: string; amount: { currency_code: string; value: string } };
  authorization: { id: string; status: string; expiration_time?: string } | null;
  capture: { id: string; status: string } | null;
}

/** Stands for PayPal: it keeps orders and their money, and answers a repeated key once. */
export class FakePayPal {
  readonly orders = new Map<string, Order>();
  readonly requests: { method: string; path: string; headers: Headers; body: string }[] = [];
  balance = 0;
  isDown = false;
  /** What PayPal answers to an authorization, a capture or a refund. */
  readonly answers = { authorize: "CREATED", capture: "COMPLETED", refund: "COMPLETED" };
  /** A refusal of the next request that changes something. */
  failure: { status: number; issue: string } | null = null;
  /** The tokens that PayPal ended before their time. */
  ended: string[] = [];
  #tokens = 0;
  readonly #answers = new Map<string, object>();

  http: typeof fetch = async (input, init = {}) => {
    const { pathname: path } = new URL(String(input));
    const headers = new Headers(init.headers);
    const body = String(init.body ?? "");
    const method = init.method!;
    this.requests.push({ method, path, headers, body });
    if (this.isDown) return new Response(null, { status: 503 });
    if (path === "/v1/oauth2/token") {
      if (this.ended.includes("all")) {
        return Response.json({ error: "invalid_client" }, { status: 401 });
      }
      this.#tokens += 1;
      return Response.json({ access_token: `token-${this.#tokens}`, expires_in: 3600 });
    }
    if (this.ended.includes(headers.get("authorization")!)) {
      return Response.json({ error: "invalid_token" }, { status: 401 });
    }
    if (path.endsWith("/verify-webhook-signature")) {
      const rawEvent = body.slice(body.indexOf('"webhook_event":') + 16, -1);
      const isSigned = JSON.parse(body).transmission_sig === signatureOf(rawEvent);
      return Response.json({ verification_status: isSigned ? "SUCCESS" : "FAILURE" });
    }
    if (this.failure && method === "POST") {
      const { status, issue } = this.failure;
      this.failure = null;
      return Response.json({ debug_id: "d1", details: [{ issue }] }, { status });
    }
    const key = headers.get("paypal-request-id");
    const known = key && this.#answers.get(key);
    const answer = known || this.#answer(method, path, body && JSON.parse(body));
    if (key) this.#answers.set(key, structuredClone(answer));
    return Response.json(answer);
  };

  /** @param ending The end of a path. @returns The last request to it. */
  last(ending: string) {
    return this.requests.findLast(({ path }) => path.endsWith(ending))!;
  }

  #answer(method: string, path: string, body: any): object {
    const [, , resource, kind, id = "", action] = path.split("/") as string[];
    if (resource === "checkout") {
      const number = this.orders.size + 1;
      const order = this.orders.get(id) ?? {
        ...{ id: `PP${number}`, status: "CREATED", unit: body.purchase_units[0] },
        ...{ authorization: null, capture: null },
      };
      this.orders.set(order.id, order);
      if (action === "authorize") {
        order.status = "COMPLETED";
        order.authorization = { id: `A-${id}`, status: this.answers.authorize };
      }
      return shown(order);
    }
    const order = this.orders.get(id.replace(/^[AC]-/, ""))!;
    if (action === "void") order.authorization!.status = "VOIDED";
    if (kind === "authorizations" && action === "capture") {
      order.capture = { id: `C-${order.id}`, status: this.answers.capture };
      if (this.answers.capture === "COMPLETED") this.balance += Number(order.unit.amount.value);
      return order.capture;
    }
    if (action === "refund") {
      if (this.answers.refund === "COMPLETED") this.balance -= Number(body.amount.value);
      return { id: "R1", status: this.answers.refund };
    }
    return {};
  }
}

/** @param order An order. @returns It, as PayPal shows it. */
const shown = ({ id, status, unit, authorization, capture }: Order) => ({
  ...{ id, status },
  purchase_units: [
    {
      ...unit,
      ...(authorization && {
        payments: {
          authorizations: [authorization],
          ...(capture && { captures: [capture] }),
        },
      }),
    },
  ],
});

/** @param paypal What stands for PayPal. @returns The payments of a store. */
export function paymentsOf(paypal: FakePayPal): PayPalPayments {
  const credentials = { clientId: "client", clientSecret: "secret" };
  const environment = "sandbox" as const;
  const client = new PayPalClient({ ...credentials, environment }, paypal.http);
  return new PayPalPayments(client, { webhookId: "WH1", environment });
}

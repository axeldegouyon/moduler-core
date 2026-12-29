import { createHmac } from "node:crypto";
import type { PaymentIntent } from "./client.ts";

export const KEYS = { apiKey: "sk_test_sample", webhookSecret: "whsec_sample" };

/** @param event An event of Stripe. @param secret Of the webhook. @param at When, in seconds. @returns The message, signed. */
export function signed(
  event: object,
  secret: string = KEYS.webhookSecret,
  at: number = Math.floor(Date.now() / 1000),
): { rawBody: string; headers: Record<string, string> } {
  const rawBody = JSON.stringify(event);
  const mac = createHmac("sha256", secret).update(`${at}.${rawBody}`).digest("hex");
  return { rawBody, headers: { "stripe-signature": `t=${at},v1=${mac}` } };
}

/** What the bank says of the next charge of a saved card. */
type Answer = "accept" | "decline" | "confirm";

interface Intent extends PaymentIntent {
  isManual: boolean;
  customer: string | null;
  isKept: boolean;
}

/** Stands for Stripe: it keeps payments and cards, and answers a repeated key once. */
export class FakeStripe {
  readonly intents = new Map<string, Intent>();
  readonly requests: { method: string; path: string; body: URLSearchParams; key: string | null }[] =
    [];
  /** The cards of each customer. */
  readonly #cards = new Map<string, string[]>();
  readonly #answers = new Map<string, object>();
  answer: Answer = "accept";
  /** In the smallest unit. */
  balance = 0;
  isDown = false;

  http: typeof fetch = async (input, init = {}) => {
    const { pathname: path } = new URL(String(input));
    const method = init.method!;
    const key = new Headers(init.headers).get("idempotency-key");
    const body = new URLSearchParams(String(init.body ?? ""));
    this.requests.push({ method, path, body, key });
    if (this.isDown) return fail(400, { type: "invalid_request_error", code: "account_invalid" });
    const known = key && this.#answers.get(key);
    if (known) return Response.json(known);
    const answer = this.#answer(method, path, body);
    if (key && answer.ok) this.#answers.set(key, await answer.clone().json());
    return answer;
  };

  /** @param ref A payment that its customer pays in the form. */
  pay(ref: string): void {
    const intent = this.intents.get(ref)!;
    if (intent.status !== "requires_payment_method") return;
    if (intent.isKept) this.#cards.set(intent.customer!, ["pm_1"]);
    Object.assign(intent, { status: "succeeded", payment_method: "pm_1" });
    this.balance += intent.amount;
  }

  #answer(method: string, path: string, body: URLSearchParams): Response {
    const [, , resource, id, action] = path.split("/") as string[];
    if (resource === "customers") {
      if (!id) return Response.json({ id: "cus_stripe" });
      const card = { brand: "visa", last4: "4242", exp_month: 12, exp_year: 2030, country: "FR" };
      return Response.json({ data: (this.#cards.get(id) ?? []).map((one) => ({ id: one, card })) });
    }
    if (resource === "payment_methods") {
      for (const [customer, cards] of this.#cards) {
        this.#cards.set(
          customer,
          cards.filter((card) => card !== id),
        );
      }
      return Response.json({ id });
    }
    if (resource === "refunds") {
      const amount = Number(body.get("amount"));
      this.balance -= amount;
      return Response.json({ id: "re_1", status: "succeeded" });
    }
    if (!id) return this.#open(body);
    const intent = this.intents.get(id)!;
    if (method === "GET") return Response.json(intent);
    const isRight = action === "capture" ? intent.status === "requires_capture" : isOpen(intent);
    if (!isRight) return fail(400, { code: "payment_intent_unexpected_state" });
    intent.status = action === "capture" ? "succeeded" : "canceled";
    if (action === "capture") this.balance += intent.amount;
    return Response.json(intent);
  }

  #open(body: URLSearchParams): Response {
    const id = `pi_${this.intents.size + 1}`;
    const intent: Intent = {
      ...{ id, status: "requires_payment_method", amount: Number(body.get("amount")) },
      ...{ currency: body.get("currency")!, client_secret: `${id}_secret` },
      payment_method: body.get("payment_method"),
      metadata: { amount: body.get("metadata[amount]")! },
      isManual: body.get("capture_method") === "manual",
      customer: body.get("customer"),
      isKept: body.get("setup_future_usage") === "off_session",
    };
    this.intents.set(id, intent);
    if (!body.get("confirm")) return Response.json(intent);
    if (this.answer === "decline") {
      const error = { code: "card_declined", decline_code: "insufficient_funds" };
      Object.assign(intent, { payment_method: null, last_payment_error: error });
      return fail(402, { type: "card_error", ...error, payment_intent: intent });
    }
    intent.status = this.answer === "confirm" ? "requires_action" : "requires_capture";
    return Response.json(intent);
  }
}

/** @param intent A payment. @returns Whether it can still be closed. */
const isOpen = ({ status }: Intent) => !["succeeded", "canceled", "processing"].includes(status);

/** @param status The status. @param error What Stripe says. @returns The answer. */
const fail = (status: number, error: object) => Response.json({ error }, { status });

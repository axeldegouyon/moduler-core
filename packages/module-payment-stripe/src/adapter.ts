import {
  type AffiliatePayoutGateway,
  type CardPort,
  type KnownPayment,
  type PaymentAdapter,
  type PaymentMessage,
  PaymentRefusedError,
  type PaymentReport,
  type PaymentRequest,
  type PaymentStatus,
} from "@moduler/sdk/service";
import { StripeCards } from "./cards.ts";
import { type PaymentIntent, type StripeClient, StripeError } from "./client.ts";
import { readDispute, type StripeDispute } from "./disputes.ts";
import { stripeUnits, toMinorUnits } from "./units.ts";
import { isSignedByStripe } from "./webhooks.ts";

const STATUSES: Readonly<Record<PaymentIntent["status"], PaymentStatus>> = {
  requires_payment_method: "WAITING",
  requires_confirmation: "WAITING",
  requires_action: "WAITING",
  processing: "PENDING",
  requires_capture: "HELD",
  succeeded: "PAID",
  canceled: "CANCELLED",
};

/** What the store is set up with. */
export interface StripeOptions {
  webhookSecret: string;
  /** The list of payment methods to offer, when the account has several. */
  paymentMethodConfiguration?: string | undefined;
  /** Whether the keys are those of the test mode. */
  isTest: boolean;
}

interface Refund {
  payment_intent?: string | { id: string } | null;
  amount: number;
  currency: string;
  status?: string;
}

/**
 * Payments by Stripe, with its payment intents. What a customer pays in the form is taken at once,
 * because many methods cannot hold money. A saved card is charged by the store, which holds the
 * money until the order exists.
 */
export class StripePayments implements PaymentAdapter {
  readonly cards: CardPort;
  readonly payouts?: AffiliatePayoutGateway;
  readonly #client: StripeClient;
  readonly #options: StripeOptions;

  /** @param client Stripe's API. @param options The settings of the store. @param payouts What pays the affiliates. */
  constructor(client: StripeClient, options: StripeOptions, payouts?: AffiliatePayoutGateway) {
    this.#client = client;
    this.#options = options;
    this.cards = new StripeCards(client);
    if (payouts) this.payouts = payouts;
  }

  /** @inheritdoc */
  async open(request: PaymentRequest): Promise<PaymentReport> {
    const { id, amount, currencyCode, description, card, customerRef, savesCard } = request;
    const { paymentMethodConfiguration } = this.#options;
    const body = {
      amount: toMinorUnits(amount, currencyCode),
      currency: currencyCode,
      description,
      customer: customerRef,
      metadata: { payment_id: id, amount },
      ...(card
        ? {
            payment_method: card.id,
            confirm: true,
            capture_method: "manual",
            // Nobody can come back from another page.
            automatic_payment_methods: { enabled: true, allow_redirects: "never" },
            ...(card.isCustomerAway && { off_session: true }),
          }
        : {
            capture_method: "automatic",
            automatic_payment_methods: { enabled: true },
            payment_method_configuration: paymentMethodConfiguration,
            ...(savesCard && { setup_future_usage: "off_session" }),
          }),
    };
    try {
      return reportOf(await this.#client.post<PaymentIntent>("/v1/payment_intents", body, id));
    } catch (error) {
      if (!(error instanceof StripeError) || error.status !== 402) throw error;
      // The bank refused the saved card. The payment exists, and says why.
      if (!error.intent) throw new PaymentRefusedError(error.reason);
      const report = reportOf(error.intent);
      return { ...report, refusal: report.refusal ?? error.reason };
    }
  }

  /** @inheritdoc */
  async read(ref: string): Promise<PaymentReport> {
    return reportOf(await this.#client.get<PaymentIntent>(pathOf(ref)));
  }

  /** @inheritdoc A payment is taken once, so that it needs no key. */
  async capture({ ref }: KnownPayment): Promise<PaymentReport> {
    return this.#finish(ref, "capture", ["PAID", "CANCELLED"]);
  }

  /** @inheritdoc A payment is closed once, so that it needs no key. */
  async cancel({ ref }: KnownPayment): Promise<PaymentReport> {
    return this.#finish(ref, "cancel", ["CANCELLED", "PAID"]);
  }

  /** @inheritdoc */
  async refund({ ref, currencyCode }: KnownPayment, amount: number, key: string): Promise<void> {
    const body = { payment_intent: ref, amount: toMinorUnits(amount, currencyCode) };
    let refund: Refund;
    try {
      refund = await this.#client.post<Refund>("/v1/refunds", body, key);
    } catch (error) {
      if (!(error instanceof StripeError) || error.retryable) throw error;
      throw new PaymentRefusedError(error.reason);
    }
    if (refund.status === "failed" || refund.status === "canceled") {
      throw new PaymentRefusedError(`refund_${refund.status}`);
    }
  }

  /** @inheritdoc */
  async readWebhook(
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<PaymentMessage | null> {
    if (!isSignedByStripe(rawBody, headers["stripe-signature"], this.#options.webhookSecret)) {
      return null;
    }
    const event = JSON.parse(rawBody) as {
      id: string;
      type: string;
      created: number;
      data: { object: unknown };
    };
    const { id, type, data } = event;
    if (type.startsWith("payment_intent.")) {
      return { id, kind: "payment", ref: (data.object as PaymentIntent).id };
    }
    if (type.startsWith("charge.dispute.")) {
      const at = new Date(event.created * 1000);
      return { id, kind: "dispute", dispute: readDispute(data.object as StripeDispute, at) };
    }
    if (type === "refund.failed") {
      const { payment_intent, amount, currency } = data.object as Refund;
      const ref = idOf(payment_intent);
      if (ref) return { id, kind: "refund-failed", ref, amount: amount / stripeUnits(currency) };
    }
    return { id, kind: "ignored" };
  }

  /** @inheritdoc */
  disputeUrl(ref: string): string {
    const { isTest } = this.#options;
    return `https://dashboard.stripe.com/${isTest ? "test/" : ""}disputes/${encodeURIComponent(ref)}`;
  }

  /**
   * End a payment. Stripe refuses when it is over already: where it is now is then the answer.
   *
   * @param ref The payment.
   * @param action What to do with it.
   * @param ends The states in which nothing is left to do.
   * @returns The payment.
   */
  async #finish(
    ref: string,
    action: "capture" | "cancel",
    ends: readonly PaymentStatus[],
  ): Promise<PaymentReport> {
    try {
      return reportOf(await this.#client.post<PaymentIntent>(`${pathOf(ref)}/${action}`));
    } catch (error) {
      if (!(error instanceof StripeError) || error.retryable) throw error;
      const report = await this.read(ref);
      if (ends.includes(report.status)) return report;
      // Such as a bank transfer that is on its way: it can only be asked again later.
      throw error;
    }
  }
}

/** @param ref A payment. @returns Its path. */
const pathOf = (ref: string) => `/v1/payment_intents/${encodeURIComponent(ref)}`;

/** @param value An id, or what it names. @returns The id. */
const idOf = (value: string | { id: string } | null | undefined): string | null =>
  (typeof value === "object" ? value?.id : value) ?? null;

/** @param intent A payment at Stripe. @returns It, in the words of the store. */
function reportOf(intent: PaymentIntent): PaymentReport {
  const { id, currency, client_secret, last_payment_error: failure } = intent;
  const status = STATUSES[intent.status];
  const isWaiting = status === "WAITING";
  // Stripe takes some currencies in larger steps than the store counts them.
  const asked = Number(intent.metadata?.amount);
  const isAsked = toMinorUnits(asked, currency) === intent.amount;
  return {
    ref: id,
    status,
    amount: isAsked ? asked : intent.amount / stripeUnits(currency),
    currencyCode: currency,
    captureRef: null,
    // A confirmation that the bank asks for after a refusal is a new try.
    refusal:
      intent.status === "requires_payment_method" && failure
        ? (failure.decline_code ?? failure.code ?? "card_declined")
        : null,
    cardId: idOf(intent.payment_method),
    next: isWaiting ? { kind: "form", data: { client_secret } } : null,
  };
}

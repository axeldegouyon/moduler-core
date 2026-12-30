import {
  type AffiliatePayoutGateway,
  type KnownPayment,
  type PaymentAdapter,
  type PaymentMessage,
  PaymentRefusedError,
  type PaymentReport,
  type PaymentRequest,
  type PaymentStatus,
} from "@moduler/sdk/service";
import { type Money, type PayPalClient, PayPalError, toMoney } from "./client.ts";
import { type PayPalDispute, readDispute } from "./disputes.ts";

/** What the store is set up with. */
export interface PayPalOptions {
  /** Id of the webhook that points to this store. */
  webhookId: string;
  environment: "sandbox" | "live";
}

interface Transaction {
  id: string;
  status: string;
}

interface PayPalOrder {
  id: string;
  status: string;
  purchase_units?: {
    reference_id?: string;
    amount?: Money;
    payments?: {
      authorizations?: (Transaction & { expiration_time?: string })[];
      captures?: Transaction[];
    };
  }[];
}

interface WebhookResource {
  id?: string;
  amount?: Money;
  supplementary_data?: { related_ids?: { order_id?: string } };
  links?: { href?: string }[];
}

/** The customer has to choose another way to pay, in the window of PayPal. */
const REFUSALS = ["INSTRUMENT_DECLINED", "PAYER_ACTION_REQUIRED", "PAYER_CANNOT_PAY"];
/** The order was authorized meanwhile, by another request of the store. */
const IS_DONE = ["ORDER_ALREADY_AUTHORIZED"];
/** The parts of a path that name an order or a capture. */
const ORDER = /\/v2\/checkout\/orders\/([^/?#]+)/;
const CAPTURE = /\/v2\/payments\/captures\/([^/?#]+)/;

/**
 * Payments by PayPal, with its orders. The customer approves an order at PayPal. The store then
 * holds its money, and takes it once its own order exists.
 */
export class PayPalPayments implements PaymentAdapter {
  readonly payouts?: AffiliatePayoutGateway;
  readonly #client: PayPalClient;
  readonly #options: PayPalOptions;

  /** @param client PayPal's API. @param options The settings of the store. @param payouts What pays the affiliates. */
  constructor(client: PayPalClient, options: PayPalOptions, payouts?: AffiliatePayoutGateway) {
    this.#client = client;
    this.#options = options;
    if (payouts) this.payouts = payouts;
  }

  /** @inheritdoc */
  async open({ id, amount, currencyCode, description }: PaymentRequest): Promise<PaymentReport> {
    const unit = {
      // PayPal has no cents in some currencies, so the unit is named after what the store asked.
      ...{ reference_id: String(amount), custom_id: id, description: description.slice(0, 127) },
      amount: toMoney(amount, currencyCode),
    };
    const body = { intent: "AUTHORIZE", purchase_units: [unit] };
    return reportOf(
      await this.#client.request<PayPalOrder>("POST", "/v2/checkout/orders", body, id),
    );
  }

  /** @inheritdoc */
  async read(ref: string): Promise<PaymentReport> {
    const order = await this.#order(ref);
    if (order.status !== "APPROVED") return reportOf(order);
    try {
      // The customer accepted: PayPal waits for the store. It does this once for an order.
      await this.#client.request("POST", `${pathOf(ref)}/authorize`, {});
    } catch (error) {
      if (!(error instanceof PayPalError)) throw error;
      if (REFUSALS.includes(error.issue)) {
        return { ...reportOf(order), refusal: error.issue.toLowerCase() };
      }
      if (!IS_DONE.includes(error.issue)) throw error;
    }
    return reportOf(await this.#order(ref));
  }

  /** @inheritdoc The key is the one of the money that is held: it is taken once. */
  async capture({ ref }: KnownPayment): Promise<PaymentReport> {
    const order = await this.#order(ref);
    const report = reportOf(order);
    const held = partsOf(order).authorization;
    if (report.status !== "HELD" || !held) {
      if (["PAID", "PENDING", "CANCELLED"].includes(report.status)) return report;
      throw new PaymentRefusedError(report.refusal ?? "not_authorized");
    }
    try {
      await this.#client.request(
        "POST",
        `/v2/payments/authorizations/${encodeURIComponent(held.id)}/capture`,
        { final_capture: true },
        `capture-${held.id}`,
      );
    } catch (error) {
      throw final(error);
    }
    return this.#settled(ref);
  }

  /** @inheritdoc */
  async refund(payment: KnownPayment, amount: number, key: string): Promise<void> {
    const captureId =
      payment.captureRef ?? partsOf(await this.#order(payment.ref)).capture?.id ?? null;
    if (!captureId) throw new PaymentRefusedError("not_captured");
    let refund: Partial<Transaction>;
    try {
      refund = await this.#client.request<Partial<Transaction>>(
        "POST",
        `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`,
        { amount: toMoney(amount, payment.currencyCode) },
        key,
      );
    } catch (error) {
      throw final(error);
    }
    if (refund.status === "FAILED" || refund.status === "CANCELLED") {
      throw new PaymentRefusedError(`refund_${refund.status.toLowerCase()}`);
    }
  }

  /** @inheritdoc */
  async cancel({ ref }: KnownPayment): Promise<PaymentReport> {
    const order = await this.#order(ref);
    const report = reportOf(order);
    const { authorization } = partsOf(order);
    if (["PAID", "CANCELLED", "REFUSED"].includes(report.status)) return report;
    // An order that nobody approved holds no money, and expires by itself.
    if (!authorization) return { ...report, status: "CANCELLED", next: null };
    try {
      await this.#client.request(
        "POST",
        `/v2/payments/authorizations/${encodeURIComponent(authorization.id)}/void`,
        {},
        `void-${authorization.id}`,
      );
    } catch (error) {
      const now = reportOf(await this.#order(ref));
      if (now.status !== "CANCELLED" && now.status !== "PAID") throw error;
      return now;
    }
    return { ...report, status: "CANCELLED" };
  }

  /** @inheritdoc */
  async readWebhook(
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<PaymentMessage | null> {
    const { webhookId } = this.#options;
    if (!(await this.#client.verifyWebhook(webhookId, rawBody, headers))) return null;
    const event = JSON.parse(rawBody) as {
      id: string;
      event_type: string;
      create_time: string;
      resource: unknown;
    };
    const { id, event_type: type } = event;
    if (type.startsWith("CUSTOMER.DISPUTE.")) {
      const dispute = readDispute(event.resource as PayPalDispute, event.create_time);
      return { id, kind: "dispute", dispute };
    }
    const resource = event.resource as WebhookResource;
    if (type === "PAYMENT.REFUND.FAILED") {
      const ref = linked(resource, CAPTURE);
      const amount = Number(resource.amount?.value);
      if (ref && amount) return { id, kind: "refund-failed", ref, amount };
    }
    const ref = refOf(type, resource);
    return ref ? { id, kind: "payment", ref } : { id, kind: "ignored" };
  }

  /** @inheritdoc */
  disputeUrl(ref: string): string {
    const host =
      this.#options.environment === "sandbox" ? "www.sandbox.paypal.com" : "www.paypal.com";
    return `https://${host}/resolutioncenter/${encodeURIComponent(ref)}`;
  }

  /** @param ref A payment that was just taken. @returns It. @throws {PaymentRefusedError} If PayPal could not. */
  async #settled(ref: string): Promise<PaymentReport> {
    const report = reportOf(await this.#order(ref));
    if (report.status === "REFUSED") throw new PaymentRefusedError(report.refusal!);
    return report;
  }

  /** @param ref An order. @returns It, at PayPal. */
  #order(ref: string): Promise<PayPalOrder> {
    return this.#client.request("GET", pathOf(ref));
  }
}

/** @param ref An order. @returns Its path. */
const pathOf = (ref: string) => `/v2/checkout/orders/${encodeURIComponent(ref)}`;

/** @param order An order. @returns The money that it holds, and the money that was taken. */
function partsOf({ purchase_units }: PayPalOrder) {
  const payments = purchase_units?.[0]?.payments;
  return {
    authorization: payments?.authorizations?.at(-1) ?? null,
    capture: payments?.captures?.at(-1) ?? null,
  };
}

/**
 * Read where a payment is. An order only tells that it was authorized once: the money can be
 * refused, given back or taken since then.
 *
 * @param order The order at PayPal.
 * @returns The status, and why PayPal refused.
 */
function statusOf(order: PayPalOrder): { status: PaymentStatus; refusal: string | null } {
  const { authorization, capture } = partsOf(order);
  const refused = (what: Transaction) =>
    ({ status: "REFUSED", refusal: what.status.toLowerCase() }) as const;
  if (capture) {
    if (capture.status === "DECLINED" || capture.status === "FAILED") return refused(capture);
    return { status: capture.status === "PENDING" ? "PENDING" : "PAID", refusal: null };
  }
  if (authorization) {
    const { status, expiration_time } = authorization;
    if (status === "DENIED") return refused(authorization);
    const isOver = expiration_time !== undefined && Date.parse(expiration_time) < Date.now();
    if (status === "VOIDED" || isOver) return { status: "CANCELLED", refusal: null };
    return { status: status === "PENDING" ? "PENDING" : "HELD", refusal: null };
  }
  return { status: order.status === "VOIDED" ? "CANCELLED" : "WAITING", refusal: null };
}

/** @param order An order at PayPal. @returns The payment, in the words of the store. */
function reportOf(order: PayPalOrder): PaymentReport {
  const [unit] = order.purchase_units ?? [];
  const { currency_code, value } = unit!.amount!;
  const asked = Number(unit!.reference_id);
  const isAsked = toMoney(asked, currency_code).value === value;
  const { status, refusal } = statusOf(order);
  return {
    ref: order.id,
    ...{ status, refusal },
    amount: isAsked ? asked : Number(value),
    currencyCode: currency_code.toLowerCase(),
    captureRef: partsOf(order).capture?.id ?? null,
    cardId: null,
    next: status === "WAITING" ? { kind: "form", data: { id: order.id } } : null,
  };
}

/** @param type The name of an event. @param resource What it is about. @returns The payment, if it is about one. */
function refOf(type: string, resource: WebhookResource): string | null {
  if (type === "CHECKOUT.ORDER.APPROVED") return resource.id ?? null;
  if (!type.startsWith("PAYMENT.AUTHORIZATION.") && !type.startsWith("PAYMENT.CAPTURE.")) {
    return null;
  }
  const order = resource.supplementary_data?.related_ids?.order_id ?? linked(resource, ORDER);
  // The store knows the money that it took by its own id too.
  return order ?? (type.startsWith("PAYMENT.CAPTURE.") ? (resource.id ?? null) : null);
}

/** @param resource What an event is about. @param path What to look for in its links. @returns The id of it. */
function linked({ links = [] }: WebhookResource, path: RegExp): string | null {
  for (const { href = "" } of links) {
    const id = path.exec(href)?.[1];
    if (id) return decodeURIComponent(id);
  }
  return null;
}

/** @param error What failed. @returns It; a refusal for good is told apart from a failure. */
function final(error: unknown): unknown {
  return error instanceof PayPalError && !error.retryable
    ? new PaymentRefusedError(error.issue.toLowerCase())
    : error;
}

/** The server part of a payment module. */
export interface PaymentAdapter {
  /**
   * The provider of Medusa: an instance of a class that extends `AbstractPaymentProvider`.
   * Medusa calls it `pp_<name>_<name>`, with the name of the module.
   *
   * @param cradle What Medusa gives to a provider, such as its logger.
   */
  createProvider(cradle: Record<string, unknown>): object;
  /** Reads the payments that customers contest at their bank. */
  disputes?: DisputeProvider;
  /** Pays the affiliates, when the account allows it. The definition has a `payoutAccount`. */
  payouts?: AffiliatePayoutGateway;
  /** Keeps cards and charges them again. The definition has a `saveCard`. */
  cards?: CardPort;
}

/** A card that a provider keeps, without anything that could pay. */
export interface CardDetails {
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
}

/** What a payment says about its card. */
export interface CardPaymentView {
  /** The provider's id of the card, once there is one. */
  cardId: string | null;
  /** Whether the card may be charged again while the customer is away. */
  isSaved: boolean;
  /** Why the bank refused the card, as a code; null when it did not. */
  refusal: string | null;
  /** What the browser needs when the bank wants the customer to confirm. */
  clientSecret: string | null;
}

/** Translates the payments by card between the store and a provider, which has its own words. */
export interface CardPort {
  /** @param method A payment method, as the provider describes it. @returns Its card, if it is one. */
  describe(method: Readonly<Record<string, unknown>>): CardDetails | null;
  /**
   * @param cardId A saved card.
   * @param isCustomerAway Whether nobody can confirm, as for a renewal.
   * @returns What opens a payment that holds the money at once.
   */
  charge(cardId: string, isCustomerAway: boolean): Record<string, unknown>;
  /** @param data What Medusa keeps of a payment. @returns What it says about its card. */
  read(data: Readonly<Record<string, unknown>>): CardPaymentView;
}

export interface PayoutRequest {
  payoutId: string;
  /** Sent again unchanged on a retry, so that the provider pays once. */
  idempotencyKey: string;
  amount: number;
  currencyCode: string;
  account: string;
}

/** Where a payout is. A paid one can still be returned later. */
export type PayoutState =
  { state: "PENDING" } | { state: "PAID" } | { state: "FAILED"; reason: string };

export type PayoutWebhook = { externalEventId: string } & (
  | { kind: "payout"; providerRef: string; result: PayoutState }
  | { kind: "account"; account: string; ready: boolean }
  | { kind: "ignored" }
);

/** Raised when a provider refuses a payout for good; a retry would be refused again. */
export class PayoutRefusedError extends Error {
  /** The provider's code. */
  readonly reason: string;

  /** @param reason The provider's code. */
  constructor(reason: string) {
    super(`The payout was refused: ${reason}`);
    this.name = "PayoutRefusedError";
    this.reason = reason;
  }
}

/** Pays affiliates through one provider. */
export interface AffiliatePayoutGateway {
  /**
   * Prepare the account that receives payouts.
   *
   * @param affiliate The affiliate; `account` is what the store already knows of it: the email
   *   they typed in, or the id that this method returned before.
   * @param returnUrl Where the provider sends the affiliate back.
   * @returns The account, whether it can be paid, and the page to finish on, if any.
   */
  onboard(
    affiliate: { id: string; email: string; account: string | null },
    returnUrl: string,
  ): Promise<{ account: string; ready: boolean; url: string | null }>;
  /**
   * Send a payout.
   *
   * @param payout The payout.
   * @returns The provider's reference and its state.
   * @throws {PayoutRefusedError} If the provider refuses it for good; other errors can be retried.
   */
  send(payout: PayoutRequest): Promise<{ providerRef: string; result: PayoutState }>;
  /** @param providerRef A sent payout. @returns Its state. */
  getStatus(providerRef: string): Promise<PayoutState>;
  /**
   * Check and read a webhook.
   *
   * @param rawBody The exact body.
   * @param headers The headers.
   * @returns What it says, or null when it is not from the provider.
   */
  verifyWebhook(
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<PayoutWebhook | null>;
}

/** Where a dispute is. */
export type DisputeStatus = "OPEN" | "UNDER_REVIEW" | "WON" | "LOST";

/** What a provider says about a dispute, in the same words for every provider. */
export interface DisputeReport {
  ref: string;
  amount: number;
  currencyCode: string;
  reason: string;
  status: DisputeStatus;
  dueBy: Date | null;
  openedAt: Date;
  reportedAt: Date;
}

/** A message of a provider about a dispute, once its signature is checked. */
export interface DisputeWebhook {
  /** The same for a repeated message. */
  eventId: string;
  /** The provider's id of the payment. */
  paymentRef: string | null;
  report: DisputeReport;
}

/** Port to a payment provider, for the payments its customers contest. */
export interface DisputeProvider {
  /** The key of a payment's data that holds the id a dispute names. */
  readonly paymentKey: string;
  /** @param body A webhook, not checked yet. @returns Whether it is about a dispute. */
  isAbout(body: Readonly<Record<string, unknown>>): boolean;
  /**
   * @param rawBody The exact body received.
   * @param headers The headers received.
   * @returns The message, or null when the provider did not sign it.
   */
  read(rawBody: string, headers: Readonly<Record<string, unknown>>): Promise<DisputeWebhook | null>;
  /** @param ref The provider's id of a dispute. @returns The page where the store answers it, if any. */
  portalUrl(ref: string): string | null;
}

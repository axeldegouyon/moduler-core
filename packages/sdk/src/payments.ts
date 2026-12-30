/**
 * Where a payment is.
 *
 * - `WAITING`: the customer has not paid yet.
 * - `PENDING`: they did, and the provider or the bank still examines it. Nothing is sure.
 * - `HELD`: the money is set aside, and the store can take it.
 * - `PAID`: the store has the money.
 * - `REFUSED`, `CANCELLED`: it is over, and nothing was taken.
 */
export type PaymentStatus = "WAITING" | "PENDING" | "HELD" | "PAID" | "REFUSED" | "CANCELLED";

/** A payment to open. */
export interface PaymentRequest {
  /** The id of the payment for the store. Sent again unchanged, it opens the same payment. */
  id: string;
  /** In the unit of the currency, such as 12.5 euros. */
  amount: number;
  /** In lower case. */
  currencyCode: string;
  /** What the customer reads at their bank or on the page of the provider. */
  description: string;
  /** The language of the customer, such as `fr-BE`. */
  locale: string;
  email: string | null;
  /** Where the customer comes back from a page of the provider or of their bank. */
  returnUrl: string;
  /** What {@link CardPort.remember} gave for this customer. */
  customerRef: string | null;
  /** Whether the card is kept, to be charged again later. */
  savesCard: boolean;
  /** A kept card to charge at once. The money is held, never taken. */
  card: { id: string; isCustomerAway: boolean } | null;
}

/** What the customer does next: fill in the form of the module, or go to a page of the provider. */
export type PaymentStep =
  { kind: "form"; data: Record<string, unknown> } | { kind: "page"; url: string };

/** What a provider says of a payment. */
export interface PaymentReport {
  /** Its id for the provider. */
  ref: string;
  status: PaymentStatus;
  amount: number;
  currencyCode: string;
  /** The id of the money that was taken, when the provider gives it another one. A dispute names it. */
  captureRef: string | null;
  /** Why the bank refused, as a code. A payment that still waits may be tried again. */
  refusal: string | null;
  /** The card that paid, once there is one. */
  cardId: string | null;
  /** Set as long as the customer has something to do. */
  next: PaymentStep | null;
}

/** A payment that was opened. */
export type KnownPayment = Pick<PaymentReport, "ref" | "captureRef" | "amount" | "currencyCode">;

/** What a message of a provider says, once its signature is checked. */
export type PaymentMessage = {
  /** The same for a repeated message. */
  id: string;
} & (
  | {
      /** The payment changed: the store reads it again. */
      kind: "payment";
      ref: string;
    }
  | { kind: "dispute"; dispute: DisputeReport }
  | {
      /** The bank sent the money of a refund back. */
      kind: "refund-failed";
      /** The id of the payment, or the one of the money that was taken. */
      ref: string;
      amount: number;
    }
  | { kind: "ignored" }
);

/** Raised when a provider refuses for good; a retry would be refused again. */
export class PaymentRefusedError extends Error {
  /** The provider's code. */
  readonly reason: string;

  /** @param reason The provider's code. */
  constructor(reason: string) {
    super(`The payment was refused: ${reason}`);
    this.name = "PaymentRefusedError";
    this.reason = reason;
  }
}

/**
 * The server part of a payment module. Each method may be called twice with the same key: the
 * second call changes nothing. An error that is not a {@link PaymentRefusedError} is tried again.
 */
export interface PaymentAdapter {
  /** @param request What to pay. @returns The payment, with what the customer does next. */
  open(request: PaymentRequest): Promise<PaymentReport>;
  /**
   * Read a payment. When the provider waits for the store to hold the money that the customer
   * accepted to pay, this does it.
   *
   * @param ref Its id for the provider.
   * @returns Where it is now.
   */
  read(ref: string): Promise<PaymentReport>;
  /** @param payment Money that is held. @param key Of this capture. @returns The payment, once it is taken. */
  capture(payment: KnownPayment, key: string): Promise<PaymentReport>;
  /** @param payment Money that was taken. @param amount How much to give back. @param key Of this refund. */
  refund(payment: KnownPayment, amount: number, key: string): Promise<void>;
  /**
   * Close a payment that no money was taken for.
   *
   * @param payment The payment.
   * @param key Of this call.
   * @returns The payment. One that was paid meanwhile stays `PAID`: the store then refunds it.
   */
  cancel(payment: KnownPayment, key: string): Promise<PaymentReport>;
  /**
   * Read a message.
   *
   * @param rawBody The exact body.
   * @param headers The headers.
   * @returns What it says, or null when the provider did not sign it.
   */
  readWebhook(
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<PaymentMessage | null>;
  /** @param ref The provider's id of a dispute. @returns The page where the store answers it, if any. */
  disputeUrl?(ref: string): string | null;
  /** Pays the affiliates, when the account allows it. The definition has a `payoutAccount`. */
  payouts?: AffiliatePayoutGateway;
  /** Keeps cards. The definition has `keepsCards`. */
  cards?: CardPort;
}

/** A card that a provider keeps, without anything that could pay. */
export interface KeptCard {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
}

/** The cards that a provider keeps for the customers. */
export interface CardPort {
  /** @param customer A customer of the store. @returns Their id for the provider. */
  remember(customer: { id: string; email: string; name: string | null }): Promise<string>;
  /** @param customerRef Who, for the provider. @returns Their cards. */
  list(customerRef: string): Promise<KeptCard[]>;
  /** @param customerRef Who, for the provider. @param cardId One of their cards, which is forgotten. */
  remove(customerRef: string, cardId: string): Promise<void>;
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
  /** The payment, or the money that was taken, by its id for the provider. */
  paymentRef: string | null;
  amount: number;
  currencyCode: string;
  reason: string;
  status: DisputeStatus;
  dueBy: Date | null;
  openedAt: Date;
  reportedAt: Date;
}

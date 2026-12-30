import {
  type AffiliatePayoutGateway,
  PayoutRefusedError,
  type PayoutRequest,
  type PayoutState,
  type PayoutWebhook,
} from "@moduler/contracts";
import { readMessage, type SignedMessage, signMessage } from "./signature.js";

/** Pays affiliates with money that does not exist. */
export class SandboxPayouts implements AffiliatePayoutGateway {
  /** What was sent since the start; the key makes a repeat count once. */
  readonly sent = new Map<string, number>();
  readonly #options: { secret: string; isRefused: boolean };

  /** @param options What signs the messages, and whether every payout is refused. */
  constructor(options: { secret: string; isRefused: boolean }) {
    this.#options = options;
  }

  /** @param affiliate An affiliate. @returns Their account: an email is enough. */
  async onboard(affiliate: { email: string; account: string | null }) {
    return { account: affiliate.account ?? affiliate.email, ready: true, url: null };
  }

  /** @inheritdoc */
  async send(payout: PayoutRequest): Promise<{ providerRef: string; result: PayoutState }> {
    if (this.#options.isRefused) throw new PayoutRefusedError("SANDBOX_REFUSED");
    this.sent.set(payout.idempotencyKey, payout.amount);
    return { providerRef: `sandbox_${payout.idempotencyKey}`, result: { state: "PAID" } };
  }

  /** @inheritdoc */
  async getStatus(): Promise<PayoutState> {
    return { state: "PAID" };
  }

  /** @param providerRef A payout. @param result What became of it. @returns The message about it. */
  sign(providerRef: string, result: PayoutState): SignedMessage {
    return signMessage(this.#options.secret, { providerRef, result });
  }

  /** @inheritdoc */
  async verifyWebhook(
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<PayoutWebhook | null> {
    const { secret } = this.#options;
    const message = readMessage<{ providerRef: string; result: PayoutState }>(
      secret,
      rawBody,
      headers,
    );
    if (!message) return null;
    const { providerRef, result } = message;
    return {
      externalEventId: `${providerRef}:${result.state}`,
      kind: "payout",
      providerRef,
      result,
    };
  }
}

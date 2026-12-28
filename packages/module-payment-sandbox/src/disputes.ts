import type { DisputeProvider, DisputeStatus, DisputeWebhook } from "@moduler/config";
import { readMessage, type SignedMessage, signMessage } from "./signature.ts";

/** How long the store has to answer. */
const ANSWER_DAYS = 7;
const TYPE = "dispute";

/** What the sandbox says about a payment that a customer contests. */
export interface SandboxDispute {
  /** The id of the payment. */
  paymentId: string;
  amount: number;
  currency: string;
  status: DisputeStatus;
}

interface Message extends SandboxDispute {
  type: typeof TYPE;
  at: string;
}

/** Customers who contest a payment that never moved any money. */
export class SandboxDisputes implements DisputeProvider {
  readonly paymentKey = "id";
  readonly #secret: string;

  /** @param secret Signs the messages. */
  constructor(secret: string) {
    this.#secret = secret;
  }

  /** @param dispute What happens. @param at When. @returns The message that tells the store. */
  sign(dispute: SandboxDispute, at: Date = new Date()): SignedMessage {
    return signMessage(this.#secret, { type: TYPE, ...dispute, at } satisfies object);
  }

  /** @inheritdoc */
  isAbout(body: Readonly<Record<string, unknown>>): boolean {
    return body.type === TYPE;
  }

  /** @inheritdoc */
  async read(
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<DisputeWebhook | null> {
    const message = readMessage<Message>(this.#secret, rawBody, headers);
    if (!message) return null;
    const { paymentId, amount, currency, status } = message;
    const at = new Date(message.at);
    const dueBy = new Date(at);
    dueBy.setUTCDate(dueBy.getUTCDate() + ANSWER_DAYS);
    return {
      eventId: `${paymentId}:${status}`,
      paymentRef: paymentId,
      report: {
        ref: `dispute_${paymentId}`,
        amount,
        currencyCode: currency,
        reason: "sandbox",
        status,
        dueBy: status === "OPEN" ? dueBy : null,
        openedAt: at,
        reportedAt: at,
      },
    };
  }

  /** @returns Null: there is no page, an operator records the result in the admin. */
  portalUrl(): null {
    return null;
  }
}

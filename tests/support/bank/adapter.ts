import type {
  CardPort,
  DisputeStatus,
  KeptCard,
  KnownPayment,
  PaymentAdapter,
  PaymentMessage,
  PaymentReport,
  PaymentRequest,
  PaymentStatus,
} from "@moduler/contracts";
import { SandboxPayouts } from "./payouts.js";
import { readMessage, type SignedMessage, signMessage } from "./signature.js";

/** How long the store has to answer a customer who contests. */
const ANSWER_DAYS = 7;
const DAY_MS = 86_400_000;
/** Between the parts of the id of a payment. */
const SEPARATOR = "|";
/** The code of every refusal. */
const DECLINED = "card_declined";

/** What the bank answers. `confirm` asks the customer first, as many banks do for a saved card. */
export type SandboxAnswer = "accept" | "decline" | "contest" | "confirm";

export interface SandboxOptions {
  answer: SandboxAnswer;
  /** Signs the messages. */
  secret: string;
  /** Called with a payment that was taken, when its customer contests it. */
  contest?(payment: KnownPayment): void;
}

/** What the sandbox says about a payment that a customer contests. */
export interface SandboxDispute {
  /** The id of the payment. */
  ref: string;
  amount: number;
  currencyCode: string;
  status: DisputeStatus;
}

type Message =
  | { type: "dispute"; at: string; dispute: SandboxDispute }
  | { type: "payment"; ref: string }
  | { type: "refund-failed"; ref: string; amount: number };

interface Payment {
  status: PaymentStatus;
  cardId: string | null;
}

/**
 * A bank that moves no money. Its payments are in memory, but their id says enough to go on after
 * a restart: a payment that it does not know any more is one that was accepted.
 */
export class SandboxPayments implements PaymentAdapter {
  /** Refuses every request, to see what the store does then. */
  isDown = false;
  /** What the bank answers from now on. */
  answer: SandboxAnswer;
  /** The money taken and given back since the start; the key makes a repeat count once. */
  readonly movements = new Map<string, number>();
  readonly payouts: SandboxPayouts;
  readonly cards: CardPort;
  readonly #payments = new Map<string, Payment>();
  /** The cards that their customers took away. */
  readonly #removed = new Set<string>();
  readonly #options: SandboxOptions;

  /** @param options What the bank answers, and what signs its messages. */
  constructor(options: SandboxOptions) {
    this.#options = options;
    this.answer = options.answer;
    this.payouts = new SandboxPayouts({
      secret: options.secret,
      isRefused: options.answer === "decline",
    });
    this.cards = {
      remember: async ({ id }) => id,
      list: async (customerRef) => {
        this.#assertUp();
        const card = cardOf(customerRef);
        return this.#removed.has(card.id) ? [] : [card];
      },
      remove: async (_customerRef, cardId) => void this.#removed.add(cardId),
    };
  }

  /** @inheritdoc */
  async open(request: PaymentRequest): Promise<PaymentReport> {
    this.#assertUp();
    const { id, amount, currencyCode, card, savesCard, customerRef } = request;
    const ref = [id, amount, currencyCode].join(SEPARATOR);
    if (!this.#payments.has(ref)) {
      const kept = savesCard && customerRef ? cardOf(customerRef).id : null;
      if (kept) this.#removed.delete(kept);
      const status = { decline: "REFUSED", confirm: "WAITING" } as const;
      this.#payments.set(ref, {
        status: this.answer in status ? status[this.answer as keyof typeof status] : "HELD",
        cardId: card?.id ?? kept,
      });
    }
    return this.read(ref);
  }

  /** @param ref A payment that waits, and that its customer confirms. */
  confirm(ref: string): void {
    this.#move(ref, "HELD");
  }

  /** @inheritdoc */
  async read(ref: string): Promise<PaymentReport> {
    this.#assertUp();
    const [, amount, currencyCode] = ref.split(SEPARATOR) as [string, string, string];
    const { status, cardId } = this.#find(ref);
    return {
      ...{ ref, status, amount: Number(amount), currencyCode, cardId },
      captureRef: null,
      refusal: status === "REFUSED" ? DECLINED : null,
      next: status === "WAITING" ? { kind: "form", data: { ref } } : null,
    };
  }

  /** @inheritdoc */
  async capture(payment: KnownPayment): Promise<PaymentReport> {
    this.#assertUp();
    const { ref, amount } = payment;
    const { status } = this.#find(ref);
    if (status === "HELD") {
      this.movements.set(`capture:${ref}`, amount);
      this.#move(ref, "PAID");
      if (this.answer === "contest") this.#options.contest?.(payment);
    }
    return this.read(ref);
  }

  /** @inheritdoc */
  async refund({ ref }: KnownPayment, amount: number, key: string): Promise<void> {
    this.#assertUp();
    this.movements.set(`refund:${ref}:${key}`, -amount);
  }

  /** @inheritdoc */
  async cancel({ ref }: KnownPayment): Promise<PaymentReport> {
    this.#assertUp();
    // A payment that was taken is refunded, not cancelled.
    if (this.#find(ref).status !== "PAID") this.#move(ref, "CANCELLED");
    return this.read(ref);
  }

  /** @param message What to say. @returns The message, signed. */
  sign(message: Message): SignedMessage {
    return signMessage(this.#options.secret, message);
  }

  /** @param dispute What happens. @param at When. @returns The message that tells the store. */
  signDispute(dispute: SandboxDispute, at: Date = new Date()): SignedMessage {
    return this.sign({ type: "dispute", at: at.toISOString(), dispute });
  }

  /** @inheritdoc */
  async readWebhook(
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<PaymentMessage | null> {
    const message = readMessage<Message>(this.#options.secret, rawBody, headers);
    if (!message) return null;
    if (message.type === "payment") {
      return { id: `payment:${message.ref}`, kind: "payment", ref: message.ref };
    }
    if (message.type === "refund-failed") {
      const { ref, amount } = message;
      return { id: `refund-failed:${ref}:${amount}`, kind: "refund-failed", ref, amount };
    }
    const { ref, status, amount, currencyCode } = message.dispute;
    const at = new Date(message.at);
    return {
      id: `dispute:${ref}:${status}`,
      kind: "dispute",
      dispute: {
        ...{ ref: `dispute_${ref}`, paymentRef: ref, amount, currencyCode, status },
        ...{ reason: "sandbox", openedAt: at, reportedAt: at },
        dueBy: status === "OPEN" ? new Date(at.getTime() + ANSWER_DAYS * DAY_MS) : null,
      },
    };
  }

  /** @param ref A payment. @returns Where it is. */
  #find(ref: string): Payment {
    return this.#payments.get(ref) ?? { status: "HELD", cardId: null };
  }

  /** @param ref A payment. @param status Where it is from now on. */
  #move(ref: string, status: PaymentStatus): void {
    this.#payments.set(ref, { ...this.#find(ref), status });
  }

  /** @throws {Error} While the bank does not answer. */
  #assertUp(): void {
    if (this.isDown) throw new Error("The payment sandbox is down");
  }
}

/** @param customerRef A customer. @returns The only card that they can have. */
function cardOf(customerRef: string): KeptCard {
  return {
    ...{ id: `card_${customerRef}`, brand: "visa", last4: "4242" },
    ...{ exp_month: 12, exp_year: new Date().getUTCFullYear() + 2 },
  };
}

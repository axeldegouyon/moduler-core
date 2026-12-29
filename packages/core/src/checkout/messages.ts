import type { Disputes } from "../disputes/index.js";
import type { PaymentAdapters, Payments, Refunds } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import type { Queue } from "../platform/queue.js";
import { isFirstTime } from "../webhooks/index.js";
import { followPayment } from "./checkout.js";

interface Dependencies {
  changes: Changes;
  queue: Pick<Queue, "send">;
  adapters: Pick<PaymentAdapters, "find">;
  payments: Pick<Payments, "byRef">;
  refunds: Pick<Refunds, "returned">;
  disputes: Pick<Disputes, "report">;
}

/** Reads what the payment providers tell the store. */
export class PaymentMessages {
  /** @param deps The payments and what a message changes. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Read a message. The provider is answered at once: a job then does what follows.
   *
   * @param provider The payment module.
   * @param rawBody The exact body.
   * @param headers The headers.
   * @returns False when the provider did not sign it.
   */
  async receive(
    provider: string,
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    const { adapters, changes, disputes } = this.deps;
    const message = await adapters.find(provider)?.readWebhook(rawBody, headers);
    if (!message) return false;
    if (message.kind === "ignored") return true;
    await changes.run(async (db) => {
      if (!(await isFirstTime(db, `payment:${provider}`, message.id))) return;
      if (message.kind === "dispute") await disputes.report(db, provider, message.dispute);
      else await this.#read(db, provider, message);
    });
    return true;
  }

  /** @param db The transaction. @param provider The payment module. @param message What it says of a payment. */
  async #read(
    db: Db,
    provider: string,
    message:
      { kind: "payment"; ref: string } | { kind: "refund-failed"; ref: string; amount: number },
  ): Promise<void> {
    const { payments, refunds, queue } = this.deps;
    const payment = await payments.byRef(provider, message.ref, db);
    if (!payment) return;
    if (message.kind === "payment") {
      await queue.send(db, followPayment, { id: payment.id });
    } else if (payment.order_id) {
      await refunds.returned(payment.order_id, message.amount, payment.currency_code, db);
    }
  }
}

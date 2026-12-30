import {
  type KnownPayment,
  type PaymentReport,
  PaymentRefusedError,
  type StoreConfig,
} from "@moduler/contracts";
import type { NextStep } from "@moduler/contracts/shop";
import type { Selectable } from "kysely";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, lockKey } from "../platform/database.js";
import { conflict, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { SignedLinks } from "../platform/links.js";
import { defineJob, type Queue } from "../platform/queue.js";
import type { PaymentAdapters } from "./adapters.js";
import type { PaymentTable } from "./tables.js";

/** Gives the money of a payment back, when it does not become an order. */
export const releasePayment = defineJob<{ id: string }>("release-payment", { tries: 30 });

export type PaymentRecord = Selectable<PaymentTable>;

/** The task that looks for the payments that nobody follows runs as often. */
const FORGOTTEN_MINUTES = 10;
const ABANDONED_MINUTES = 24 * 60;

/** What to pay, and how. */
export interface PaymentWish {
  cartId: string;
  amount: number;
  currencyCode: string;
  provider: string;
  savesCard?: boolean;
  /** A kept card to charge at once. */
  card?: { id: string; isCustomerAway: boolean } | null;
  buyer: { customerId: string | null; email: string; name: string | null; locale: string };
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "sendAll">;
  adapters: PaymentAdapters;
  links: Pick<SignedLinks, "address">;
  config: Pick<StoreConfig, "identity">;
}

/** A payment that is over is replaced by another, which may be over too. */
const MAX_PASSES = 3;
const UNSETTLED = ["WAITING", "PENDING", "HELD", "PAID"] as const;

/**
 * The payments. Their state is the one of the provider: it is read there, then written here. No
 * transaction is open while the provider answers.
 */
export class Payments {
  /** @param deps The database, the modules and the jobs. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Open a payment for a cart, or go on with the one that waits. The others are closed.
   *
   * @param wish What to pay, and how.
   * @returns The payment, and what the customer does next.
   */
  async open(wish: PaymentWish): Promise<{ payment: PaymentRecord; next: NextStep | null }> {
    for (let pass = 0; pass < MAX_PASSES; pass += 1) {
      const payment = await this.#choose(wish);
      if (payment.status !== "WAITING") return { payment, next: null };
      if (!payment.provider_ref) return this.#start(payment, wish);
      const read = await this.#read(payment);
      const { status, refusal } = read.payment;
      // A card that the bank refused is not charged again: a second try is another payment.
      if (status === "WAITING" && wish.card && refusal) await this.drop([payment.id]);
      else if (status !== "REFUSED" && status !== "CANCELLED") return read;
    }
    throw conflict("This cart is being paid in another window");
  }

  /**
   * Ask the provider where a payment is.
   *
   * @param id The payment.
   * @returns It, and what the customer still has to do.
   */
  async refresh(id: string): Promise<{ payment: PaymentRecord; next: NextStep | null }> {
    const payment = await this.get(id);
    return payment.provider_ref ? this.#read(payment) : { payment, next: null };
  }

  /** @param id A payment. @returns It, as it was written last. */
  async get(id: string): Promise<PaymentRecord> {
    const payment = await this.deps.db
      .selectFrom("payment")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!payment) throw notFound("Unknown payment");
    return payment;
  }

  /** @param cartId A cart. @returns The payment that may become its order: the one that is the furthest. */
  async ofCart(cartId: string): Promise<PaymentRecord | null> {
    const known = await this.#unsettled(cartId);
    const rank = ({ status }: PaymentRecord) => (UNSETTLED as readonly string[]).indexOf(status);
    return known.sort((a, b) => rank(b) - rank(a))[0] ?? null;
  }

  /** @param orderId An order. @returns Its payments. */
  async ofOrder(orderId: string, db: Db = this.deps.db): Promise<PaymentRecord[]> {
    return db
      .selectFrom("payment")
      .selectAll()
      .where("order_id", "=", orderId)
      .orderBy("created_at")
      .execute();
  }

  /** @param provider A payment module. @param ref An id that it gave. @returns The payment. */
  async byRef(provider: string, ref: string, db: Db = this.deps.db): Promise<PaymentRecord | null> {
    const payment = await db
      .selectFrom("payment")
      .selectAll()
      .where("provider", "=", provider)
      .where((where) => where.or([where("provider_ref", "=", ref), where("capture_ref", "=", ref)]))
      .executeTakeFirst();
    return payment ?? null;
  }

  /**
   * Take the money that a payment holds.
   *
   * @param payment The payment.
   * @returns It, once it is taken, or when it cannot be any more.
   */
  async capture(payment: PaymentRecord): Promise<PaymentRecord> {
    if (payment.status !== "HELD") return payment;
    const adapter = this.deps.adapters.get(payment.provider);
    try {
      return await this.#save(
        payment,
        await adapter.capture(knownOf(payment), `${payment.id}:take`),
      );
    } catch (error) {
      if (!(error instanceof PaymentRefusedError)) throw error;
      // The provider says why: the money may have been given back, or the hold may be over.
      return (await this.#read(payment)).payment;
    }
  }

  /**
   * Give the money of a payment back, whatever its state, and close it.
   *
   * @param id A payment that does not become an order.
   */
  async release(id: string): Promise<void> {
    const payment = await this.get(id);
    if (payment.order_id || !(UNSETTLED as readonly string[]).includes(payment.status)) return;
    if (!payment.provider_ref) {
      await this.#end(id, 0);
      return;
    }
    const adapter = this.deps.adapters.get(payment.provider);
    let taken: KnownPayment | null = payment.status === "PAID" ? knownOf(payment) : null;
    if (!taken) {
      const report = await adapter.cancel(knownOf(payment), `${id}:cancel`);
      if (report.status === "PAID") taken = report;
    }
    if (taken) await adapter.refund(taken, taken.amount, `${id}:release`);
    await this.#end(id, taken ? payment.amount : 0);
  }

  /**
   * Find the payments that nobody follows: the customer closed the page, or a message was lost.
   *
   * @param now The moment.
   * @returns Their ids. One that the customer did not pay is read twice only: after some minutes,
   *   then once it is too old.
   */
  async forgotten(now: Date = new Date()): Promise<string[]> {
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000);
    const rows = await this.deps.db
      .selectFrom("payment")
      .select("id")
      .where("order_id", "is", null)
      .where("created_at", "<", ago(FORGOTTEN_MINUTES))
      .where((where) =>
        where.or([
          where("status", "in", ["PENDING", "HELD", "PAID"]),
          where.and([
            where("status", "=", "WAITING"),
            where.or([
              where("created_at", ">=", ago(2 * FORGOTTEN_MINUTES)),
              where("created_at", "<", ago(ABANDONED_MINUTES)),
            ]),
          ]),
        ]),
      )
      .orderBy("created_at")
      .limit(500)
      .execute();
    return rows.map(({ id }) => id);
  }

  /** @param payment A payment. @param now The moment. @returns Whether its customer will not pay it any more. */
  isAbandoned({ status, created_at }: PaymentRecord, now: Date = new Date()): boolean {
    const age = now.getTime() - created_at.getTime();
    return status === "WAITING" && age > ABANDONED_MINUTES * 60_000;
  }

  /**
   * Take payments off their cart: no order can be placed with them any more. A job then gives
   * their money back.
   *
   * @param ids The payments.
   * @param db A transaction, if there is one.
   */
  async drop(ids: readonly string[], db?: Db): Promise<void> {
    if (ids.length === 0) return;
    await this.deps.changes.run(async (transaction) => {
      const dropped = await transaction
        .updateTable("payment")
        .set({ cart_id: null, updated_at: new Date() })
        .where("id", "=", anyOf(ids))
        .where("order_id", "is", null)
        .returning("id")
        .execute();
      await this.deps.queue.sendAll(transaction, releasePayment, dropped);
    }, db);
  }

  /**
   * Give a payment to the order that it pays.
   *
   * @param db The transaction that places the order.
   * @param payment The payment, as it was when the order was priced.
   * @param orderId The order.
   * @throws {StoreError} If it was given up or used meanwhile.
   */
  async attach(db: Db, payment: PaymentRecord, orderId: string): Promise<void> {
    const attached = await db
      .updateTable("payment")
      .set({ order_id: orderId, updated_at: new Date() })
      .where("id", "=", payment.id)
      .where("cart_id", "=", payment.cart_id)
      .where("order_id", "is", null)
      .where("status", "in", ["HELD", "PAID"])
      .returning("id")
      .executeTakeFirst();
    if (!attached) throw conflict("This payment is not the one of the cart any more");
  }

  /**
   * Close the payment of an order that was cancelled.
   *
   * @param payment A payment that no money was taken for.
   * @returns It. One that was paid meanwhile stays `PAID`, and has to be refunded.
   */
  async cancel(payment: PaymentRecord): Promise<PaymentRecord> {
    if (!(["WAITING", "PENDING", "HELD"] as string[]).includes(payment.status)) return payment;
    const adapter = this.deps.adapters.get(payment.provider);
    return this.#save(payment, await adapter.cancel(knownOf(payment), `${payment.id}:cancel`));
  }

  /** @param cartId A cart. @returns Its payments that may still become an order. */
  #unsettled(cartId: string, db: Db = this.deps.db): Promise<PaymentRecord[]> {
    return db
      .selectFrom("payment")
      .selectAll()
      .where("cart_id", "=", cartId)
      .where("order_id", "is", null)
      .where("status", "in", UNSETTLED)
      .orderBy("created_at", "desc")
      .execute();
  }

  /**
   * Choose the payment of a cart: the one that waits, or a new one. Two pages that ask at the same
   * instant get the same, or a card could be charged twice.
   *
   * @param wish What to pay.
   * @returns The payment.
   */
  async #choose(wish: PaymentWish): Promise<PaymentRecord> {
    const { cartId: cart_id, provider, amount, currencyCode, savesCard = false } = wish;
    return this.deps.changes.run(async (db) => {
      await lockKey(db, `payment:${cart_id}`);
      const known = await this.#unsettled(cart_id, db);
      const same = known.filter(
        (one) => one.amount === amount && one.currency_code === currencyCode,
      );
      const chosen =
        same.find(({ status }) => status !== "WAITING") ??
        same.find(
          (one) =>
            one.provider === provider &&
            one.saves_card === savesCard &&
            one.card_ref === (wish.card?.id ?? null),
        );
      const others = known.filter((one) => one !== chosen);
      await this.drop(
        others.map(({ id }) => id),
        db,
      );
      if (chosen) return chosen;
      return db
        .insertInto("payment")
        .values({
          ...{ id: newId("pay"), cart_id, provider, amount, status: "WAITING" },
          ...{
            currency_code: currencyCode,
            saves_card: savesCard,
            card_ref: wish.card?.id ?? null,
          },
        })
        .returningAll()
        .executeTakeFirstOrThrow();
    }) as Promise<PaymentRecord>;
  }

  /** @param payment A payment that its provider may not know. @param wish How to pay. @returns It, once it is open. */
  async #start(payment: PaymentRecord, { buyer, card = null, savesCard = false }: PaymentWish) {
    const { adapters, links, config } = this.deps;
    const adapter = adapters.get(payment.provider);
    try {
      const report = await adapter.open({
        id: payment.id,
        amount: payment.amount,
        currencyCode: payment.currency_code,
        description: config.identity.name,
        locale: buyer.locale,
        email: buyer.email,
        returnUrl: links.address(buyer.locale, "checkout/return"),
        customerRef: savesCard || card ? await this.#customerRef(payment.provider, buyer) : null,
        savesCard,
        card,
      });
      return { payment: await this.#save(payment, report), next: report.next };
    } catch (error) {
      if (!(error instanceof PaymentRefusedError)) throw error;
      const refused = await this.deps.db
        .updateTable("payment")
        .set({ status: "REFUSED", refusal: error.reason, updated_at: new Date() })
        .where("id", "=", payment.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      return { payment: refused, next: null };
    }
  }

  /** @param provider Who keeps the card. @param buyer Whose. @returns Their id at the provider. */
  async #customerRef(provider: string, buyer: PaymentWish["buyer"]): Promise<string> {
    const { db, adapters } = this.deps;
    const { cards } = adapters.get(provider);
    if (!cards) throw notAllowed("This payment cannot keep a card");
    if (!buyer.customerId) throw notAllowed("Sign in to keep a card");
    const known = await db
      .selectFrom("payment_customer")
      .select("provider_ref")
      .where("customer_id", "=", buyer.customerId)
      .where("provider", "=", provider)
      .executeTakeFirst();
    if (known) return known.provider_ref;
    const { customerId, email, name } = buyer;
    const provider_ref = await cards.remember({ id: customerId, email, name });
    await db
      .insertInto("payment_customer")
      .values({ customer_id: customerId, provider, provider_ref })
      .onConflict((conflict) => conflict.doNothing())
      .execute();
    return provider_ref;
  }

  /** @param payment A payment that its provider knows. @returns It, as the provider sees it now. */
  async #read(payment: PaymentRecord) {
    const report = await this.deps.adapters.get(payment.provider).read(payment.provider_ref!);
    return { payment: await this.#save(payment, report), next: report.next };
  }

  /**
   * Write what the provider says. A payment that is over stays so, whatever an older answer says.
   *
   * @param payment The payment.
   * @param report The answer.
   * @returns The payment.
   */
  async #save(payment: PaymentRecord, report: PaymentReport): Promise<PaymentRecord> {
    const { status } = report;
    const now = new Date();
    if (report.amount !== payment.amount || report.currencyCode !== payment.currency_code) {
      throw new Error(
        `The payment ${payment.id} is ${payment.amount} ${payment.currency_code}, but its provider says ${report.amount} ${report.currencyCode}`,
      );
    }
    const saved = await this.deps.db
      .updateTable("payment")
      .set({
        ...{ status, provider_ref: report.ref, refusal: report.refusal, updated_at: now },
        ...(report.captureRef && { capture_ref: report.captureRef }),
        ...(report.cardId && status !== "WAITING" && { card_ref: report.cardId }),
        ...(status === "HELD" && !payment.held_at && { held_at: now }),
        ...(status === "PAID" && !payment.paid_at && { paid_at: now }),
        ...(status === "CANCELLED" && { cancelled_at: now }),
      })
      .where("id", "=", payment.id)
      .where("status", "not in", ["PAID", "REFUSED", "CANCELLED"])
      .returningAll()
      .executeTakeFirst();
    return saved ?? this.get(payment.id);
  }

  /** @param id A payment that does not become an order. @param refunded What was given back. */
  async #end(id: string, refunded: number): Promise<void> {
    await this.deps.db
      .updateTable("payment")
      .set({ status: "CANCELLED", refunded, cancelled_at: new Date(), updated_at: new Date() })
      .where("id", "=", id)
      .where("order_id", "is", null)
      .execute();
  }

  /** @param before Delete the payments that brought no money and no order, and are older. */
  async purge(before: Date): Promise<void> {
    await this.deps.db
      .deleteFrom("payment")
      .where("order_id", "is", null)
      .where("created_at", "<", before)
      .where("status", "in", ["REFUSED", "CANCELLED"])
      .execute();
  }
}

/** @param payment A payment. @returns What its provider needs to know of it. */
export function knownOf(payment: PaymentRecord): KnownPayment {
  return {
    ref: payment.provider_ref!,
    captureRef: payment.capture_ref,
    amount: payment.amount,
    currencyCode: payment.currency_code,
  };
}

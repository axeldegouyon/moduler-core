import type { StoreConfig } from "@moduler/config";
import type { CardPayment } from "@moduler/config/shop";
import type { Selectable } from "kysely";
import type { Alerts } from "../alerts/index.js";
import type { AccountCarts } from "../cart/index.js";
import type { Checkout, Placement } from "../checkout/index.js";
import type { Events } from "../events/index.js";
import { CardRefusedError, type Payments, type SavedCards } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db } from "../platform/database.js";
import { addDays, dayIn } from "../platform/day.js";
import { conflict, notAllowed, StoreError } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { defineJob, type Queue } from "../platform/queue.js";
import type { SubscriptionNotices, SubscriptionRecord } from "./notices.js";
import { nextChargeAttempt } from "./retry.js";
import { aboutCustomer, LEASE_MS, referenceOf, type Subscriptions } from "./subscriptions.js";
import type { SubscriptionRenewalTable } from "./tables.js";

/** Tells a customer of their next delivery. */
export const announceRenewal = defineJob<{ id: string }>("announce-renewal");
/** Charges a delivery. Tried once: its claim ends, then the next run claims it again. */
export const chargeRenewal = defineJob<{ id: string }>("charge-renewal", { tries: 1 });

type RenewalRecord = Selectable<SubscriptionRenewalTable>;
const DAY_MS = 86_400_000;
/** Why a bank refuses a charge that its customer has to confirm in person. */
const AUTHENTICATION = "authentication_required";

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "sendAll">;
  subscriptions: Subscriptions;
  notices: Pick<SubscriptionNotices, "send">;
  accountCarts: Pick<AccountCarts, "build">;
  /** The checkout, which places the orders of the renewals. */
  checkout: () => Pick<Checkout, "payWithCard">;
  payments: Pick<Payments, "ofCart">;
  cards: Pick<SavedCards, "usable">;
  events: Pick<Events, "publish">;
  alerts: Pick<Alerts, "raise">;
  config: Pick<StoreConfig, "subscriptions" | "identity">;
}

/** Announces the deliveries of the subscriptions, then charges them. */
export class SubscriptionRenewals {
  /** @param deps The subscriptions, the cards and the checkout. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Find the renewals to announce and those to charge. Each one is a job of its own: a problem with
   * one does not stop the others.
   *
   * @param now The moment.
   */
  async run(now: Date = new Date()): Promise<void> {
    const { changes, queue, config } = this.deps;
    const { noticeDays } = config.subscriptions;
    const today = dayIn(config.identity.timeZone, now);
    await changes.run(async (db) => {
      await this.#open(db, addDays(today, noticeDays));
      const unannounced = await this.#current(db)
        .where("renewal.notified_at", "is", null)
        .execute();
      await queue.sendAll(db, announceRenewal, unannounced);
      const due = await this.#current(db)
        .where("renewal.renewal_on", "<=", today)
        .where("renewal.notified_at", "<=", new Date(now.getTime() - noticeDays * DAY_MS))
        .where((where) =>
          where.or([
            where("renewal.next_attempt_at", "is", null),
            where("renewal.next_attempt_at", "<=", now),
          ]),
        )
        .forUpdate("renewal")
        .skipLocked()
        .execute();
      await db
        .updateTable("subscription_renewal")
        .set({ next_attempt_at: new Date(now.getTime() + LEASE_MS), updated_at: now })
        .where("id", "=", anyOf(due.map(({ id }) => id)))
        .execute();
      await queue.sendAll(db, chargeRenewal, due);
    });
  }

  /** @param id A renewal that its customer was not told of. */
  async announceOne(id: string): Promise<void> {
    const found = await this.#read(id);
    if (!found || found.renewal.notified_at) return;
    await this.#orPostpone(found, () => this.#announce(found));
  }

  /** @param id A renewal that was claimed. @param now The moment. */
  async charge(id: string, now: Date = new Date()): Promise<void> {
    const found = await this.#read(id);
    if (!found) return;
    await this.#orPostpone(found, async () => {
      try {
        const { priced } = await this.deps.subscriptions.quote(found.subscription);
        if (priced.total > found.renewal.amount) {
          // A higher amount is never charged before the customer was told.
          await this.#announce(found);
          return;
        }
        const result = await this.#pay(found, true);
        if (result.status === "CONFIRMATION_REQUIRED") throw new CardRefusedError(AUTHENTICATION);
      } catch (error) {
        if (!(error instanceof CardRefusedError)) throw error;
        await this.#refused(found, error.reason, now);
      }
    });
  }

  /**
   * Pay a renewal that the bank refused, while the customer is there.
   *
   * @param subscription The subscription.
   * @returns The order, or what the customer confirms first.
   */
  async payNow(subscription: SubscriptionRecord): Promise<CardPayment> {
    const renewal = await this.deps.db
      .selectFrom("subscription_renewal")
      .selectAll()
      .where("subscription_id", "=", subscription.id)
      .where("renewal_on", "=", subscription.next_renewal_on)
      .where("status", "=", "PENDING")
      .where("attempts", ">", 0)
      .executeTakeFirst();
    if (!renewal || subscription.status !== "ACTIVE") throw notAllowed("There is nothing to pay");
    return this.#pay({ renewal, subscription }, false);
  }

  /**
   * Write down that a renewal is paid.
   *
   * @param db The transaction that places its order.
   * @param placement The order and its cart.
   */
  async onPlaced(db: Db, { cart, order }: Placement): Promise<void> {
    if (cart.kind !== "RENEWAL") return;
    const { subscriptions, events } = this.deps;
    const now = new Date();
    const renewal = await db
      .updateTable("subscription_renewal")
      .set((set) => ({
        ...{ status: "PAID" as const, order_id: order.id, last_error: null, updated_at: now },
        ...{ next_attempt_at: null, attempts: set("attempts", "+", 1) },
      }))
      .where("cart_id", "=", cart.id)
      .where("status", "=", "PENDING")
      .returningAll()
      .executeTakeFirst();
    // Skipped or cancelled while the card was charged: the money goes back.
    if (!renewal) throw conflict("This renewal is already settled");
    const subscription = await subscriptions.lock(db, renewal.subscription_id);
    const { id, variant_id, interval_days, is_ending } = subscription;
    await events.publish(
      {
        name: "subscription.renewed",
        ...(await aboutCustomer(db, subscription.customer_id)),
        properties: {
          ...{ ...referenceOf(subscription), order_id: order.id },
          ...{ value: order.total, currency: order.currency_code },
        },
      },
      db,
    );
    const offered = (await subscriptions.intervalsOf(db, [variant_id])).get(variant_id) ?? [];
    if (is_ending || !offered.includes(interval_days)) {
      await subscriptions.end(db, id, "subscription_cancelled");
    } else {
      await subscriptions.setNext(db, id, addDays(renewal.renewal_on, interval_days));
    }
  }

  /** @param db The transaction. @param until The last day. Writes the renewals down until then. */
  async #open(db: Db, until: string): Promise<void> {
    const due = await db
      .selectFrom("subscription")
      .select(["id", "next_renewal_on", "amount", "currency_code"])
      .where("status", "=", "ACTIVE")
      .where("next_renewal_on", "<=", until)
      .where((where) =>
        where.not(
          where.exists(
            where
              .selectFrom("subscription_renewal as known")
              .select("known.id")
              .whereRef("known.subscription_id", "=", "subscription.id")
              .whereRef("known.renewal_on", "=", "subscription.next_renewal_on"),
          ),
        ),
      )
      .execute();
    if (due.length === 0) return;
    await db
      .insertInto("subscription_renewal")
      .values(
        due.map(({ id, next_renewal_on, amount, currency_code }) => ({
          ...{ id: newId("renewal"), subscription_id: id, renewal_on: next_renewal_on },
          ...{ amount, currency_code },
        })),
      )
      .onConflict((conflict) => conflict.columns(["subscription_id", "renewal_on"]).doNothing())
      .execute();
  }

  /** @param db The transaction. @returns The renewals that wait, of the subscriptions that go on. */
  #current(db: Db) {
    return db
      .selectFrom("subscription_renewal as renewal")
      .innerJoin("subscription", "subscription.id", "renewal.subscription_id")
      .select("renewal.id")
      .where("renewal.status", "=", "PENDING")
      .where("subscription.status", "=", "ACTIVE")
      .whereRef("renewal.renewal_on", "=", "subscription.next_renewal_on");
  }

  /** @param id A renewal. @returns It with its subscription; undefined when it does not wait any more. */
  async #read(id: string): Promise<Renewal | undefined> {
    const { db } = this.deps;
    const renewal = await db
      .selectFrom("subscription_renewal")
      .selectAll()
      .where("id", "=", id)
      .where("status", "=", "PENDING")
      .executeTakeFirst();
    if (!renewal) return undefined;
    const subscription = await db
      .selectFrom("subscription")
      .selectAll()
      .where("id", "=", renewal.subscription_id)
      .where("status", "=", "ACTIVE")
      .where("next_renewal_on", "=", renewal.renewal_on)
      .executeTakeFirst();
    return subscription && { renewal, subscription };
  }

  /** @param found A renewal. Tells its customer what it costs today. */
  async #announce({ renewal, subscription }: Renewal): Promise<void> {
    const { changes, subscriptions, notices, db } = this.deps;
    const { id, variant_id, interval_days, is_ending } = subscription;
    const { priced } = await subscriptions.quote(subscription);
    const amount = priced.total;
    const offered = (await subscriptions.intervalsOf(db, [variant_id])).get(variant_id) ?? [];
    // Once told that a delivery is the last one, a customer is never charged for another.
    const isLast = is_ending || !offered.includes(interval_days);
    await changes.run(async (transaction) => {
      const now = new Date();
      const told = await transaction
        .updateTable("subscription_renewal")
        .set({ amount, notified_at: now, next_attempt_at: null, updated_at: now })
        .where("id", "=", renewal.id)
        .where("status", "=", "PENDING")
        .returning("id")
        .executeTakeFirst();
      if (!told) return;
      await transaction
        .updateTable("subscription")
        .set({ amount, is_ending: isLast, updated_at: now })
        .where("id", "=", id)
        .execute();
      await notices.send(
        transaction,
        isLast ? "subscription_last_delivery" : "subscription_renewal_notice",
        subscription,
        `${renewal.id}:${amount}`,
        { amount, previous_amount: subscription.amount },
      );
    });
  }

  /** @param found A renewal. @param isCustomerAway Whether nobody can confirm the payment. @returns The order, or what is confirmed first. */
  async #pay({ renewal, subscription }: Renewal, isCustomerAway: boolean): Promise<CardPayment> {
    const { cards, checkout } = this.deps;
    const card = (await cards.usable(subscription.customer_id)).find(
      ({ id }) => id === subscription.payment_method_ref,
    );
    if (!card) throw new CardRefusedError("card_removed");
    const cartId = await this.#cartOf({ renewal, subscription });
    return checkout().payWithCard(cartId, card, isCustomerAway);
  }

  /**
   * Find the cart of a renewal. One whose payment has started is kept, or a card could be charged
   * twice. Else it is made again, at the price of today.
   *
   * @param found The renewal.
   * @returns The id of the cart.
   */
  async #cartOf({ renewal, subscription }: Renewal): Promise<string> {
    const { db, payments, subscriptions, accountCarts } = this.deps;
    if (renewal.cart_id && (await payments.ofCart(renewal.cart_id))) return renewal.cart_id;
    const { customer, address, priced } = await subscriptions.quote(subscription);
    const { variant_id, quantity, shipping_method_id } = subscription;
    const { id } = await accountCarts.build({
      ...{ customer, address, kind: "RENEWAL", methodId: shipping_method_id },
      items: [{ variant_id, quantity, unit_price: priced.lines[0]!.unit_price }],
    });
    const { numUpdatedRows } = await db
      .updateTable("subscription_renewal")
      .set({ cart_id: id })
      .where("id", "=", renewal.id)
      .where("status", "=", "PENDING")
      .where("cart_id", "is not distinct from", renewal.cart_id)
      .executeTakeFirst();
    if (numUpdatedRows > 0n) return id;
    // Another window has just started to pay it: both go on with the same cart.
    const { cart_id } = await db
      .selectFrom("subscription_renewal")
      .select("cart_id")
      .where("id", "=", renewal.id)
      .executeTakeFirstOrThrow();
    return cart_id!;
  }

  /** @param found A renewal. @param reason Why the bank refused. @param now The moment. */
  async #refused({ renewal, subscription }: Renewal, reason: string, now: Date): Promise<void> {
    const { changes, subscriptions, notices, events, config } = this.deps;
    const attempts = renewal.attempts + 1;
    const next = nextChargeAttempt(attempts, config.subscriptions.retry, now);
    await changes.run(async (db) => {
      const { numUpdatedRows } = await db
        .updateTable("subscription_renewal")
        .set({
          ...{ attempts, status: next ? "PENDING" : "FAILED", next_attempt_at: next },
          ...{ last_error: reason, updated_at: now },
        })
        .where("id", "=", renewal.id)
        .where("status", "=", "PENDING")
        .executeTakeFirst();
      if (numUpdatedRows === 0n) return;
      await events.publish(
        {
          name: "subscription.payment_failed",
          ...(await aboutCustomer(db, subscription.customer_id)),
          properties: { ...referenceOf(subscription), attempt: attempts },
        },
        db,
      );
      await notices.send(
        db,
        next ? "subscription_payment_failed" : "subscription_paused",
        subscription,
        `${renewal.id}:${attempts}`,
        { confirmation_required: reason === AUTHENTICATION },
      );
      if (!next) await subscriptions.pauseIn(db, subscription.id);
    });
  }

  /**
   * Do something with a renewal. When it cannot be delivered now, it is moved to a later day.
   *
   * @param found The renewal.
   * @param work What to do.
   */
  async #orPostpone(found: Renewal, work: () => Promise<void>): Promise<void> {
    const { changes, subscriptions, notices, alerts, config } = this.deps;
    try {
      await work();
    } catch (error) {
      if (!(error instanceof StoreError) || error instanceof CardRefusedError) throw error;
      const { renewal, subscription } = found;
      // The subscription to what is not sold any more ends by itself.
      if (!(await subscriptions.isSold(subscription.variant_id))) return;
      const next = addDays(renewal.renewal_on, config.subscriptions.postponeDays);
      await changes.run(async (db) => {
        const { numUpdatedRows } = await db
          .updateTable("subscription_renewal")
          .set({ status: "POSTPONED", next_attempt_at: null, updated_at: new Date() })
          .where("id", "=", renewal.id)
          .where("status", "=", "PENDING")
          .executeTakeFirst();
        if (numUpdatedRows === 0n) return;
        await subscriptions.setNext(db, subscription.id, next);
        const about = { renewal_on: next };
        await notices.send(db, "subscription_postponed", subscription, renewal.id, about);
        const values = { id: subscription.id, date: next, error: error.message };
        await alerts.raise("renewalPostponed", values, db);
      });
    }
  }
}

/** A renewal that waits, with its subscription. */
interface Renewal {
  renewal: RenewalRecord;
  subscription: SubscriptionRecord;
}

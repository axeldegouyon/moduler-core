import { roundMoney, type StoreConfig } from "@moduler/config";
import type { Subscription } from "@moduler/config/shop";
import type { AccountCarts, PricedCart } from "../cart/index.js";
import type { Placement } from "../checkout/index.js";
import type { CustomerRecord, Customers } from "../customers/index.js";
import type { Events } from "../events/index.js";
import type { SavedCards } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, lockKey } from "../platform/database.js";
import { addDays, dayIn } from "../platform/day.js";
import { invalid, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { subjectOf } from "../platform/subject.js";
import { readTitles, type SubscriptionNotices, type SubscriptionRecord } from "./notices.js";

/** While a renewal is claimed, a card may be charged: the customer cannot skip it any more. */
export const LEASE_MS = 15 * 60_000;

/** What a customer changes. */
export interface SubscriptionChanges {
  intervalDays?: number;
  quantity?: number;
  addressId?: string;
  cardId?: string;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  customers: Pick<Customers, "address" | "keepAddress">;
  accountCarts: Pick<AccountCarts, "price" | "regionFor">;
  cards: Pick<SavedCards, "get">;
  events: Pick<Events, "publish">;
  notices: Pick<SubscriptionNotices, "send">;
  config: Pick<StoreConfig, "subscriptions" | "flags" | "defaultLocale" | "identity">;
}

/** The products that customers receive again and again. */
export class Subscriptions {
  /** @param deps The customers, the prices and the emails. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Open the subscriptions of an order.
   *
   * @param db The transaction that places it.
   * @param placement The order, its cart and its payment.
   */
  async start(db: Db, { cart, order, payment }: Placement): Promise<void> {
    const lines = order.lines.filter(({ interval_days }) => interval_days !== null);
    if (lines.length === 0) return;
    const { customers, config } = this.deps;
    const { mandate_text, mandate_version, mandate_at, customer_id, shipping_address } = cart;
    const card = payment?.card_ref;
    if (!mandate_text || !mandate_version || !mandate_at || !customer_id || !shipping_address) {
      throw notAllowed("Agree to the automatic charges to subscribe");
    }
    if (!payment || !card) throw notAllowed("The card was not saved for later charges");
    const addressId = await customers.keepAddress(db, customer_id, shipping_address);
    const today = dayIn(config.identity.timeZone, order.created_at);
    for (const line of lines) {
      const interval_days = line.interval_days!;
      const goods = line.unit_price * line.quantity;
      const subscription = await db
        .insertInto("subscription")
        .values({
          ...{ id: newId("subs"), customer_id, variant_id: line.variant_id! },
          shipping_method_id: order.shippings[0]?.shipping_method_id ?? null,
          ...{ shipping_address_id: addressId, payment_provider: payment.provider },
          ...{ payment_method_ref: card, quantity: line.quantity, interval_days },
          next_renewal_on: addDays(today, interval_days),
          amount: roundMoney(goods + order.shipping_total, order.currency_code),
          ...{ currency_code: order.currency_code, first_line_id: line.id },
          ...{ mandate_text, mandate_version, mandate_at },
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.publish(db, subscription, "subscription.created");
    }
  }

  /** @param customerId A customer. @param locale Their language. @returns Their subscriptions, the last one first. */
  async list(customerId: string, locale?: string): Promise<Subscription[]> {
    const rows = await this.deps.db
      .selectFrom("subscription")
      .selectAll()
      .where("customer_id", "=", customerId)
      .orderBy("created_at", "desc")
      .execute();
    return this.describe(rows, locale);
  }

  /** @param id A subscription. @param customerId Whose it has to be, when it matters. @returns It. @throws {StoreError} If there is none. */
  async get(id: string, customerId?: string): Promise<SubscriptionRecord> {
    const subscription = await this.deps.db
      .selectFrom("subscription")
      .selectAll()
      .where("id", "=", id)
      .$if(customerId !== undefined, (query) => query.where("customer_id", "=", customerId!))
      .executeTakeFirst();
    if (!subscription) throw notFound("Unknown subscription");
    return subscription;
  }

  /** @param subscription A subscription. @param changes What its customer changes. The next notice tells the new amount. */
  async change(subscription: SubscriptionRecord, changes: SubscriptionChanges): Promise<void> {
    const { db, customers, cards, accountCarts } = this.deps;
    const { id, status, customer_id, currency_code } = subscription;
    if (status === "CANCELLED") throw notAllowed("The subscription is cancelled");
    // The current interval can stay, even when the store does not offer it any more.
    const interval_days =
      changes.intervalDays === subscription.interval_days ? undefined : changes.intervalDays;
    if (interval_days !== undefined) {
      const offered = await this.intervalsOf(db, [subscription.variant_id]);
      if (!offered.get(subscription.variant_id)?.includes(interval_days)) {
        throw invalid("This interval is not offered");
      }
    }
    const card = changes.cardId ? await cards.get(customer_id, changes.cardId) : null;
    if (changes.addressId) {
      const address = await customers.address(customer_id, changes.addressId);
      if (!address) throw notFound("Unknown address");
      if (accountCarts.regionFor(address).currency !== currency_code) {
        throw notAllowed("The store sells there in another currency");
      }
    }
    await db
      .updateTable("subscription")
      .set({
        ...(interval_days && { interval_days, is_ending: false }),
        ...(changes.quantity && { quantity: changes.quantity }),
        ...(changes.addressId && { shipping_address_id: changes.addressId }),
        ...(card && { payment_method_ref: card.id, payment_provider: card.provider }),
        updated_at: new Date(),
      })
      .where("id", "=", id)
      .execute();
  }

  /** @param subscription A subscription whose next delivery is not sent. */
  async skip({ id }: SubscriptionRecord): Promise<void> {
    await this.deps.changes.run(async (db) => {
      const { status, next_renewal_on, interval_days, amount, currency_code } = await this.lock(
        db,
        id,
      );
      if (status !== "ACTIVE") throw notAllowed("The subscription is not active");
      const renewal = await db
        .selectFrom("subscription_renewal")
        .select(["id", "next_attempt_at"])
        .where("subscription_id", "=", id)
        .where("renewal_on", "=", next_renewal_on)
        .forUpdate()
        .executeTakeFirst();
      if (renewal && isBeingCharged(renewal.next_attempt_at)) {
        throw notAllowed("This renewal is being charged");
      }
      const skipped = { status: "SKIPPED" as const, next_attempt_at: null };
      await (renewal
        ? db
            .updateTable("subscription_renewal")
            .set({ ...skipped, updated_at: new Date() })
            .where("id", "=", renewal.id)
            .execute()
        : db
            .insertInto("subscription_renewal")
            .values({
              ...{ id: newId("renewal"), subscription_id: id, renewal_on: next_renewal_on },
              ...{ amount, currency_code, ...skipped },
            })
            .execute());
      await this.setNext(db, id, addDays(next_renewal_on, interval_days));
    });
  }

  /** @param subscription A subscription that waits until its customer resumes it. */
  async pause({ id }: SubscriptionRecord): Promise<void> {
    await this.deps.changes.run((db) => this.pauseIn(db, id));
  }

  /** @param db A transaction. @param id A subscription. Pauses it, if it was active. */
  async pauseIn(db: Db, id: string): Promise<void> {
    const paused = await db
      .updateTable("subscription")
      .set({ status: "PAUSED", updated_at: new Date() })
      .where("id", "=", id)
      .where("status", "=", "ACTIVE")
      .returningAll()
      .executeTakeFirst();
    if (paused) await this.publish(db, paused, "subscription.paused");
  }

  /** @param subscription A paused subscription. Its next delivery leaves the time to announce it. */
  async resume({ id }: SubscriptionRecord): Promise<void> {
    const { db, config } = this.deps;
    const today = dayIn(config.identity.timeZone, new Date());
    const earliest = addDays(today, config.subscriptions.noticeDays + 1);
    await db
      .updateTable("subscription")
      .set((set) => ({
        status: "ACTIVE",
        next_renewal_on: set.fn<string>("greatest", ["next_renewal_on", set.val(earliest)]),
        updated_at: new Date(),
      }))
      .where("id", "=", id)
      .where("status", "=", "PAUSED")
      .execute();
  }

  /** @param subscription A subscription that ends now. */
  async cancel({ id }: SubscriptionRecord): Promise<void> {
    await this.deps.changes.run((db) => this.end(db, id, "subscription_cancelled"));
  }

  /**
   * End a subscription, and tell its customer.
   *
   * @param db The transaction.
   * @param id The subscription.
   * @param template What the customer reads.
   */
  async end(
    db: Db,
    id: string,
    template: "subscription_cancelled" | "subscription_unavailable",
  ): Promise<void> {
    const now = new Date();
    const ended = await db
      .updateTable("subscription")
      .set({ status: "CANCELLED", cancelled_at: now, updated_at: now })
      .where("id", "=", id)
      .where("status", "!=", "CANCELLED")
      .returningAll()
      .executeTakeFirst();
    if (!ended) return;
    await this.publish(db, ended, "subscription.cancelled");
    await this.deps.notices.send(db, template, ended, `${id}:cancel`);
  }

  /** End the subscriptions to what the store does not sell any more. */
  async endWithdrawn(): Promise<void> {
    const { db, changes } = this.deps;
    const rows = await db
      .selectFrom("subscription")
      .innerJoin("variant", "variant.id", "subscription.variant_id")
      .innerJoin("product", "product.id", "variant.product_id")
      .select("subscription.id")
      .where("subscription.status", "!=", "CANCELLED")
      .where((where) =>
        where.or([
          where("variant.deleted_at", "is not", null),
          where("product.deleted_at", "is not", null),
          where("product.status", "!=", "PUBLISHED"),
        ]),
      )
      .execute();
    for (const { id } of rows) {
      await changes.run((transaction) => this.end(transaction, id, "subscription_unavailable"));
    }
  }

  /** @param variantId A variant. @returns Whether the store still sells it. */
  async isSold(variantId: string): Promise<boolean> {
    const sold = await this.deps.db
      .selectFrom("variant")
      .innerJoin("product", "product.id", "variant.product_id")
      .select("variant.id")
      .where("variant.id", "=", variantId)
      .where("variant.deleted_at", "is", null)
      .where("product.deleted_at", "is", null)
      .where("product.status", "=", "PUBLISHED")
      .executeTakeFirst();
    return sold !== undefined;
  }

  /** @param productId A product. @returns How many customers receive it again and again. */
  async subscribersOf(productId: string): Promise<number> {
    const { count } = await this.deps.db
      .selectFrom("subscription")
      .innerJoin("variant", "variant.id", "subscription.variant_id")
      .select((select) => select.fn.countAll<number>().as("count"))
      .where("variant.product_id", "=", productId)
      .where("subscription.status", "!=", "CANCELLED")
      .executeTakeFirstOrThrow();
    return Number(count);
  }

  /**
   * Compute what the next delivery of a subscription costs today.
   *
   * @param subscription The subscription.
   * @returns The amounts, with who receives it and where.
   * @throws {StoreError} If it cannot be sold or delivered now.
   */
  async quote(subscription: SubscriptionRecord) {
    const { db, customers, accountCarts } = this.deps;
    const { customer_id, shipping_address_id, variant_id, quantity } = subscription;
    const [customer, address] = await Promise.all([
      db
        .selectFrom("customer")
        .selectAll()
        .where("id", "=", customer_id)
        .executeTakeFirstOrThrow() as Promise<CustomerRecord>,
      customers.address(customer_id, shipping_address_id),
    ]);
    if (!address) throw notFound("The delivery address was removed");
    const purchase = {
      ...{ customer, address, items: [{ variant_id, quantity }] },
      methodId: subscription.shipping_method_id,
    };
    const priced: PricedCart = await accountCarts.price(purchase, subscription.interval_days);
    if (priced.currency_code !== subscription.currency_code) {
      throw notAllowed("The store sells there in another currency");
    }
    return { customer, address, priced };
  }

  /** @param rows Subscriptions. @param locale The language of the reader. @returns What their customer sees of them. */
  async describe(
    rows: readonly SubscriptionRecord[],
    locale: string = this.deps.config.defaultLocale,
  ): Promise<Subscription[]> {
    const { db, config } = this.deps;
    const variantIds = rows.map(({ variant_id }) => variant_id);
    const [titles, intervals] = await Promise.all([
      readTitles(db, variantIds, locale, config.defaultLocale),
      this.intervalsOf(db, variantIds),
    ]);
    return rows.map((row) => {
      const offered = intervals.get(row.variant_id) ?? [];
      return {
        ...{ id: row.id, status: row.status, title: titles.get(row.variant_id) ?? "" },
        ...{ variant_id: row.variant_id, quantity: row.quantity },
        ...{ interval_days: row.interval_days, intervals_days: offered },
        next_renewal_on: row.status === "ACTIVE" ? row.next_renewal_on : null,
        is_last_delivery:
          row.status !== "CANCELLED" && (row.is_ending || !offered.includes(row.interval_days)),
        ...{ amount: row.amount, currency_code: row.currency_code },
        ...{ shipping_address_id: row.shipping_address_id, card_id: row.payment_method_ref },
      };
    });
  }

  /**
   * List the subscriptions for the admin, the last one first.
   *
   * @param search Which ones.
   * @returns The subscriptions with their renewals, and how many there are.
   */
  async search(search: {
    status?: SubscriptionRecord["status"];
    customerId?: string;
    limit: number;
    offset: number;
  }) {
    const { db } = this.deps;
    const found = db
      .selectFrom("subscription")
      .innerJoin("customer", "customer.id", "subscription.customer_id")
      .$if(search.status !== undefined, (query) =>
        query.where("subscription.status", "=", search.status!),
      )
      .$if(search.customerId !== undefined, (query) =>
        query.where("subscription.customer_id", "=", search.customerId!),
      );
    const [rows, total] = await Promise.all([
      found
        .selectAll("subscription")
        .select("customer.email")
        .orderBy("subscription.created_at", "desc")
        .limit(search.limit)
        .offset(search.offset)
        .execute(),
      found.select((select) => select.fn.countAll<number>().as("count")).executeTakeFirstOrThrow(),
    ]);
    const [views, renewals] = await Promise.all([
      this.describe(rows),
      db
        .selectFrom("subscription_renewal")
        .selectAll()
        .where("subscription_id", "=", anyOf(rows.map(({ id }) => id)))
        .orderBy("renewal_on", "desc")
        .execute(),
    ]);
    const subscriptions = rows.map(({ id, customer_id, email }, index) => ({
      ...{ ...views[index]!, customer_id, email },
      renewals: renewals.filter(({ subscription_id }) => subscription_id === id),
    }));
    return { subscriptions, count: Number(total.count) };
  }

  /** @param db The database. @param variantIds Variants. @returns The intervals that each one is offered at. */
  async intervalsOf(db: Db, variantIds: readonly string[]): Promise<Map<string, number[]>> {
    if (!this.deps.config.flags.subscriptions || variantIds.length === 0) return new Map();
    const rows = await db
      .selectFrom("variant")
      .innerJoin("product", "product.id", "variant.product_id")
      .select(["variant.id", "product.subscription_intervals as intervals"])
      .where("variant.id", "=", anyOf(variantIds))
      .execute();
    return new Map(rows.map(({ id, intervals }) => [id, intervals]));
  }

  /** @param db The transaction. @param id A subscription. @returns It, which nobody else changes until the end. */
  async lock(db: Db, id: string): Promise<SubscriptionRecord> {
    await lockKey(db, `subscription:${id}`);
    return db
      .selectFrom("subscription")
      .selectAll()
      .where("id", "=", id)
      .forUpdate()
      .executeTakeFirstOrThrow();
  }

  /** @param db The transaction. @param id A subscription. @param next_renewal_on The day of its next delivery. */
  async setNext(db: Db, id: string, next_renewal_on: string): Promise<void> {
    await db
      .updateTable("subscription")
      .set({ next_renewal_on, updated_at: new Date() })
      .where("id", "=", id)
      .execute();
  }

  /** @param db The transaction. @param subscription A subscription. @param name What happened to it. */
  async publish(
    db: Db,
    subscription: SubscriptionRecord,
    name: "subscription.created" | "subscription.paused" | "subscription.cancelled",
  ): Promise<void> {
    await this.deps.events.publish(
      {
        name,
        ...(await aboutCustomer(db, subscription.customer_id)),
        properties: referenceOf(subscription),
      },
      db,
    );
  }
}

/** @param subscription A subscription. @returns What its events say of it. */
export function referenceOf({ id, variant_id, interval_days }: SubscriptionRecord) {
  return { subscription_id: id, variant_id, interval_days };
}

/** @param db The database. @param customerId A customer. @returns Whom their events are about. */
export async function aboutCustomer(db: Db, customerId: string) {
  const customer = await db
    .selectFrom("customer")
    .select("subject_id")
    .where("id", "=", customerId)
    .executeTakeFirst();
  return { subjectId: subjectOf(customer?.subject_id, customerId), customerId };
}

/** @param nextAttempt When a renewal is tried again. @returns Whether it is being charged at this instant. */
function isBeingCharged(nextAttempt: Date | null): boolean {
  const wait = nextAttempt ? nextAttempt.getTime() - Date.now() : 0;
  return wait > 0 && wait <= LEASE_MS;
}

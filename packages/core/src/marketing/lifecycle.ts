import type { StoreConfig } from "@moduler/config";
import { sql } from "kysely";
import type { Alerts } from "../alerts/index.js";
import type { Carts } from "../cart/index.js";
import type { Events } from "../events/index.js";
import { anyOf, type Db } from "../platform/database.js";
import { runEach } from "../platform/run-each.js";
import { stableUuid, subjectOf } from "../platform/subject.js";
import type { Consents } from "../privacy/index.js";
import type { Promotions } from "../promotions/index.js";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** How late an event may be: longer than an outage, short enough not to surprise anyone. */
const GRACE_MS = 2 * DAY_MS;
const LOT = 200;

interface Dependencies {
  db: Db;
  carts: Pick<Carts, "open" | "price">;
  events: Pick<Events, "publish">;
  consents: Pick<Consents, "allows">;
  promotions: Pick<Promotions, "issue">;
  alerts: Pick<Alerts, "raise">;
  config: Pick<StoreConfig, "lifecycle" | "flags">;
}

/** Whom an event is about. */
interface Subject {
  subjectId: string;
  customerId: string | null;
}

/** An order that has something to say after a while. */
interface PastOrder {
  id: string;
  number: number;
  email: string;
  customer_id: string | null;
  subject_id: string;
}

/**
 * Publishes the events that the marketing journeys start from. The id of each one is computed from
 * what it is about, so a check that runs twice never publishes it twice.
 */
export class Lifecycle {
  /** @param deps What the store knows of its visitors, and where the events go. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Remind the people who left a cart with their email in it.
   *
   * @param now The current time.
   */
  async abandonedCarts(now: Date = new Date()): Promise<void> {
    const { abandonedCartHours, lostCartDays } = this.deps.config.lifecycle;
    const from = new Date(now.getTime() - lostCartDays * DAY_MS - GRACE_MS);
    const to = new Date(now.getTime() - abandonedCartHours[0] * HOUR_MS);
    for (let last = ""; ;) {
      const lot = await this.deps.db
        .selectFrom("cart")
        .select(["id", "email", "customer_id", "subject_id", "updated_at"])
        .where("order_id", "is", null)
        .where("kind", "=", "STORE")
        .where("email", "is not", null)
        .where("updated_at", ">=", from)
        .where("updated_at", "<=", to)
        .where("id", ">", last)
        .where(({ exists, selectFrom }) =>
          exists(selectFrom("cart_line").select("id").whereRef("cart_id", "=", "cart.id")),
        )
        .orderBy("id")
        .limit(LOT)
        .execute();
      if (lot.length === 0) return;
      last = lot.at(-1)!.id;
      const due = lot.map((cart) => {
        const step = this.#stepOf(cart.updated_at, now);
        const name = step === "LOST" ? `cart.lost:${cart.id}` : `cart.abandoned:${cart.id}:${step}`;
        return { ...cart, email: cart.email!, step, eventId: stableUuid(name) };
      });
      const known = await this.#known(due.map(({ eventId }) => eventId));
      await runEach(
        due.filter(({ eventId }) => !known.has(eventId)).map((cart) => () => this.#remind(cart)),
      );
    }
  }

  /**
   * Publish what follows the visits, the deliveries and the silences.
   *
   * @param now The current time.
   */
  async run(now: Date = new Date()): Promise<void> {
    await runEach([
      () => this.abandonedBrowsing(now),
      () => this.afterDelivery(now),
      () => this.inactiveCustomers(now),
    ]);
  }

  /** @param now The current time. Recalls a product to people who looked at it and did nothing more. */
  async abandonedBrowsing(now: Date = new Date()): Promise<void> {
    const { db, consents, events, config } = this.deps;
    const { browseAbandonedHours, browseRepeatDays } = config.lifecycle;
    const to = now.getTime() - browseAbandonedHours * HOUR_MS;
    const views = await sql<{
      id: string;
      subject_id: string;
      product_id: string;
      customer_id: string;
    }>`
      select distinct on (view.subject_id, view.product_id)
        view.id, view.subject_id, view.product_id, customer.id as customer_id
      from browsing_event view
      join customer on customer.subject_id = view.subject_id and customer.deleted_at is null
      join product on product.id = view.product_id and product.status = 'PUBLISHED'
        and product.deleted_at is null
      where view.name = 'product.viewed'
        and view.occurred_at between ${new Date(to - GRACE_MS)} and ${new Date(to)}
        and not exists (
          select 1 from browsing_event later where later.subject_id = view.subject_id
            and later.name in ('cart.updated', 'checkout.started')
            and later.occurred_at >= view.occurred_at
        ) and not exists (
          select 1 from "order" where "order".customer_id = customer.id
            and "order".created_at >= view.occurred_at
        ) and not exists (
          select 1 from event_outbox done where done.subject_id = view.subject_id
            and done.name = 'product.browse_abandoned'
            and done.occurred_at >= ${new Date(now.getTime() - browseRepeatDays * DAY_MS)}
            and done.properties ->> 'product_id' = view.product_id
        )
      order by view.subject_id, view.product_id, view.occurred_at desc`.execute(db);
    await runEach(
      views.rows.map(({ id, subject_id: subjectId, customer_id: customerId, product_id }) => {
        const subject = { subjectId, customerId };
        return async () => {
          if (!(await consents.allows(subject, "MARKETING"))) return;
          await events.publish({
            ...subject,
            name: "product.browse_abandoned",
            eventId: stableUuid(`product.browse_abandoned:${id}`),
            properties: { product_id },
          });
        };
      }),
    );
  }

  /** @param now The current time. Asks for a review, then speaks of a next purchase. */
  async afterDelivery(now: Date = new Date()): Promise<void> {
    const { db, events, config } = this.deps;
    const { reviewRequestDays, repurchaseDays } = config.lifecycle;
    const reviewed = config.flags.reviews ? await this.#delivered(now, reviewRequestDays) : [];
    const again = await this.#delivered(now, repurchaseDays);
    const lines = await db
      .selectFrom("order_line")
      .select(["order_id", "product_id"])
      .where("order_id", "=", anyOf(again.map(({ id }) => id)))
      .orderBy("position")
      .execute();
    await runEach([
      ...reviewed.map(
        ({ id, number, ...order }) =>
          () =>
            events.publish({
              ...{ name: "review.requested", ...buyerOf(order) },
              eventId: stableUuid(`review.requested:${id}`),
              properties: { order_id: id, order_number: number },
            }),
      ),
      ...again.map(({ id, number, ...order }) => () => {
        const bought = lines.flatMap((line) =>
          line.order_id === id && line.product_id ? [line.product_id] : [],
        );
        return events.publish({
          ...{ name: "order.cross_sell_due", ...buyerOf(order) },
          eventId: stableUuid(`order.cross_sell_due:${id}`),
          properties: { order_id: id, order_number: number, product_ids: [...new Set(bought)] },
        });
      }),
    ]);
  }

  /** @param now The current time. Writes to those who stopped buying, then a second time with a code. */
  async inactiveCustomers(now: Date = new Date()): Promise<void> {
    const { events, config } = this.deps;
    const { inactivityDays, inactivityOfferDays, couponTemplates } = config.lifecycle;
    for (const step of [1, 2] as const) {
      const days = inactivityDays + (step === 2 ? inactivityOfferDays : 0);
      const last = await this.#lastOrders(new Date(now.getTime() - days * DAY_MS));
      const idOf = (order: PastOrder) => stableUuid(`customer.inactive:${order.id}:${step}`);
      const known = await this.#known(last.map(idOf));
      await runEach(
        last
          .filter((order) => !known.has(idOf(order)))
          .map((order) => async () => {
            const buyer = buyerOf(order);
            const reason = `customer.inactive:${order.id}`;
            const code =
              step === 2
                ? await this.#code(couponTemplates.customerInactive, order.email, buyer, reason)
                : undefined;
            await events.publish({
              ...{ name: "customer.inactive", ...buyer, eventId: idOf(order) },
              properties: { step, coupon_code: code },
            });
          }),
      );
    }
  }

  /** Publish what the age of a cart asks for: a reminder, or its loss. */
  async #remind(due: {
    id: string;
    email: string;
    customer_id: string | null;
    subject_id: string | null;
    step: 1 | 2 | 3 | "LOST";
    eventId: string;
  }): Promise<void> {
    const { db, carts, events, config } = this.deps;
    const { step, eventId } = due;
    const { cart, lines } = await carts.open(db, due.id);
    const priced = await carts.price(cart, lines);
    const subject = { subjectId: subjectOf(due.subject_id, due.id), customerId: due.customer_id };
    const about = { cart_id: due.id, value: priced.total, currency: cart.currency_code };
    if (step === "LOST") {
      await events.publish({ ...subject, name: "cart.lost", eventId, properties: about });
      return;
    }
    const code =
      step === 3
        ? await this.#code(
            config.lifecycle.couponTemplates.cartAbandoned,
            due.email,
            subject,
            `cart.abandoned:${due.id}`,
          )
        : undefined;
    const items = priced.lines.map(({ product_id, variant_id, quantity, unit_price }) => ({
      ...{ product_id, variant_id, quantity, unit_price },
    }));
    const properties = { ...about, step, coupon_code: code, items };
    await events.publish({ ...subject, name: "cart.abandoned", eventId, properties });
  }

  /** @param changedAt The last change of a cart. @param now The time. @returns What it is due. */
  #stepOf(changedAt: Date, now: Date): 1 | 2 | 3 | "LOST" {
    const { abandonedCartHours, lostCartDays } = this.deps.config.lifecycle;
    const age = now.getTime() - changedAt.getTime();
    if (age >= lostCartDays * DAY_MS) return "LOST";
    return abandonedCartHours.filter((hours) => age >= hours * HOUR_MS).length as 1 | 2 | 3;
  }

  /** @param eventIds Ids of events. @returns Those that were already published. */
  async #known(eventIds: readonly string[]): Promise<Set<string>> {
    const rows = await this.deps.db
      .selectFrom("event_outbox")
      .select("id")
      .where("id", "=", anyOf(eventIds))
      .execute();
    return new Set(rows.map(({ id }) => id));
  }

  /**
   * List the orders delivered some days ago. It is read from the supplier orders, because the
   * events are deleted long before some of these delays.
   *
   * @param now The current time.
   * @param days How long ago.
   * @returns The orders. An operator may have moved one back since: it is not among them.
   */
  #delivered(now: Date, days: number): Promise<PastOrder[]> {
    const end = now.getTime() - days * DAY_MS;
    return this.deps.db
      .selectFrom("order")
      .innerJoin("supplier_order as sent", "sent.order_id", "order.id")
      .select(["order.id", "order.number", "order.email", "order.customer_id", "order.subject_id"])
      .where("order.status", "=", "OPEN")
      .where("sent.stage", "=", "DELIVERED")
      .where("sent.id", "in", (query) =>
        query
          .selectFrom("order_stage_event")
          .select("supplier_order_id")
          .where("stage", "=", "DELIVERED")
          .where("occurred_at", ">=", new Date(end - GRACE_MS))
          .where("occurred_at", "<=", new Date(end)),
      )
      .execute();
  }

  /** @param end A moment. @returns The orders placed just before it, by people who ordered nothing since. */
  async #lastOrders(end: Date): Promise<PastOrder[]> {
    const { rows } = await sql<PastOrder>`
      select id, number, email, customer_id, subject_id from "order" last
      where status = 'OPEN' and created_at between ${new Date(end.getTime() - GRACE_MS)} and ${end}
        and not exists (
          select 1 from "order" later
          where later.email = last.email and later.created_at > last.created_at
        ) and not exists (
          select 1 from "order" later
          where later.customer_id = last.customer_id and later.created_at > last.created_at
        )`.execute(this.deps.db);
    return rows;
  }

  /**
   * Give someone the code of an offer, only if they agreed to receive offers.
   *
   * @param template The promotion that it gives, if the store has one.
   * @param email Whose code it is.
   * @param subject Whose consent counts.
   * @param reason Why they get it.
   * @returns The code. One that cannot be made never stops the reminder.
   */
  async #code(
    template: string | undefined,
    email: string,
    subject: Subject,
    reason: string,
  ): Promise<string | undefined> {
    const { consents, promotions, alerts, config } = this.deps;
    if (!template || !(await consents.allows(subject, "MARKETING"))) return undefined;
    try {
      const { couponValidDays } = config.lifecycle;
      return await promotions.issue(template, { email, reason }, couponValidDays);
    } catch (error) {
      const { message } = error as Error;
      await alerts.raise("reminderWithoutCode", { code: template, error: message });
      return undefined;
    }
  }
}

/** @param order An order. @returns Whom its events are about. */
const buyerOf = (order: Pick<PastOrder, "subject_id" | "customer_id">): Subject => ({
  subjectId: order.subject_id,
  customerId: order.customer_id,
});

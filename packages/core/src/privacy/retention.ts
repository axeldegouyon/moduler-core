import type { StoreConfig } from "@moduler/config";
import type { ActivityLog, Operators, SignInGuard } from "../accounts/index.js";
import type { Alerts } from "../alerts/index.js";
import type { Carts } from "../cart/index.js";
import type { Customers } from "../customers/index.js";
import type { Emails } from "../emails/index.js";
import type { Browsing, Events } from "../events/index.js";
import type { Payments } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db } from "../platform/database.js";
import { runEach } from "../platform/run-each.js";
import type { Promotions } from "../promotions/index.js";
import type { Reviews } from "../reviews/index.js";
import type { Consents } from "./consents.js";
import type { Privacy } from "./privacy.js";

const DAY_MS = 86_400_000;
/** One transaction for each lot, so that nobody waits for long. */
const LOT = 100;

interface Dependencies {
  db: Db;
  changes: Changes;
  events: Pick<Events, "purge">;
  browsing: Pick<Browsing, "purge" | "prepare">;
  emails: Pick<Emails, "purge">;
  consents: Pick<Consents, "purge">;
  privacy: Pick<Privacy, "purge">;
  reviews: Pick<Reviews, "purge" | "remove">;
  promotions: Pick<Promotions, "purge">;
  carts: Pick<Carts, "purge">;
  payments: Pick<Payments, "purge">;
  customers: Pick<Customers, "forgetGuests">;
  alerts: Pick<Alerts, "purge">;
  logs: Pick<ActivityLog, "purge">;
  guard: Pick<SignInGuard, "purge">;
  operators: Pick<Operators, "purge">;
  logger: { info(message: string): void };
  config: Pick<StoreConfig, "retention">;
}

/** Deletes the data whose period has ended. The settings give every period. */
export class Retention {
  /** @param deps What holds the data. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Delete everything that is past its period. A second run deletes nothing more.
   *
   * @param now The current time.
   * @throws {AggregateError} If some data could not be deleted, once the rest has been.
   */
  async run(now: Date = new Date()): Promise<void> {
    const { retention } = this.deps.config;
    const { events, browsing, emails, consents, privacy, reviews, promotions } = this.deps;
    const { carts, payments, alerts, logs, guard, operators } = this.deps;
    const since = (days: number) => new Date(now.getTime() - days * DAY_MS);
    await runEach([
      () => browsing.prepare(now),
      () => browsing.purge(since(retention.eventDays)),
      () => events.purge(since(retention.eventDays), since(retention.webhookDays)),
      () => emails.purge(since(retention.emailDays)),
      () => consents.purge(since(retention.consentDays)),
      () => privacy.purge(since(retention.privacyRequestDays)),
      () => reviews.purge(since(retention.reviewInviteDays)),
      () => promotions.purge(since(retention.couponDays)),
      () => carts.purge(since(retention.abandonedCartDays)),
      () => payments.purge(since(retention.abandonedCartDays)),
      () => alerts.purge(since(retention.auditLogDays)),
      () =>
        logs.purge({ audit: since(retention.auditLogDays), auth: since(retention.authLogDays) }),
      () => guard.purge(since(1)),
      () => operators.purge(now),
      () => this.orders(now),
    ]);
  }

  /**
   * Delete the orders that have not changed for the number of years that the store chose, with all
   * that belongs to them, and the subscriptions that ended as long ago. The commissions stay: they
   * are the accounts of an affiliate, and name nobody else.
   *
   * @param now The current time.
   * @returns How many orders were deleted.
   */
  async orders(now: Date = new Date()): Promise<number> {
    const { db, changes, reviews, customers, logger, config } = this.deps;
    const { automatic, years } = config.retention.orders;
    if (!automatic) return 0;
    const before = new Date(now);
    before.setUTCFullYear(before.getUTCFullYear() - years);
    let deleted = 0;
    for (;;) {
      const old = await db
        .selectFrom("order")
        .select(["id", "customer_id"])
        .where("updated_at", "<", before)
        .orderBy("updated_at")
        .limit(LOT)
        .execute();
      if (old.length === 0) break;
      const ids = anyOf(old.map(({ id }) => id));
      // Without its order, a review could not be found when its author asks to be erased.
      const written = await db
        .selectFrom("review")
        .innerJoin("order_line", "order_line.id", "review.order_line_id")
        .select("review.id")
        .where("order_line.order_id", "=", ids)
        .execute();
      await reviews.remove(written.map(({ id }) => id));
      await changes.run(async (transaction) => {
        await transaction.deleteFrom("order").where("id", "=", ids).execute();
        const buyers = old.flatMap(({ customer_id }) => customer_id ?? []);
        await customers.forgetGuests(transaction, buyers);
      });
      deleted += old.length;
    }
    await db
      .deleteFrom("subscription")
      .where("status", "=", "CANCELLED")
      .where("cancelled_at", "<", before)
      .execute();
    if (deleted > 0) logger.info(`${deleted} orders older than ${years} years were deleted`);
    return deleted;
  }
}

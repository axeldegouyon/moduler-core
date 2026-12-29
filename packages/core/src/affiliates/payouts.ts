import {
  type AffiliatePayoutGateway,
  PayoutRefusedError,
  type PayoutState,
  type PayoutWebhook,
  type StoreConfig,
} from "@moduler/config";
import type { Selectable } from "kysely";
import type { Alerts } from "../alerts/index.js";
import type { Emails } from "../emails/index.js";
import type { PaymentAdapters } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, lockKey } from "../platform/database.js";
import { dayIn } from "../platform/day.js";
import { notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { SignedLinks } from "../platform/links.js";
import { defineJob, type Queue } from "../platform/queue.js";
import { isFirstTime } from "../webhooks/index.js";
import { type CommissionRecord, PAYOUTS_LOCK, totalOf } from "./commissions.js";
import type { AffiliatePayoutTable } from "./tables.js";

/** Pays an affiliate. What it could not do is tried again every hour, with the same key. */
export const sendPayout = defineJob<{ id: string }>("send-payout", { tries: 5 });

export type PayoutRecord = Selectable<AffiliatePayoutTable>;

/** A way to pay the affiliates that the store has turned on. */
export interface PayoutMethod {
  name: string;
  title: string;
  /** Whether the affiliate types in the email to pay, instead of opening an account. */
  asksEmail: boolean;
  gateway: AffiliatePayoutGateway;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "sendAll">;
  adapters: PaymentAdapters;
  emails: Emails;
  alerts: Pick<Alerts, "raise">;
  links: Pick<SignedLinks, "address">;
  logger: { error(message: unknown, context?: object): void };
  config: Pick<StoreConfig, "affiliates" | "identity" | "defaultLocale">;
}

/** Pays the affiliates with the payments of the store. */
export class Payouts {
  #methods: PayoutMethod[] | undefined;

  /** @param deps The database, the payments and the emails. */
  constructor(private readonly deps: Dependencies) {}

  /** The ways to be paid that the affiliates can choose. */
  get methods(): readonly PayoutMethod[] {
    const { providers } = this.deps.config.affiliates.payouts;
    return (this.#methods ??= this.deps.adapters
      .list()
      .flatMap(({ definition: { name, title, payoutAccount }, adapter }) =>
        adapter.payouts && providers.includes(name)
          ? [{ name, title, asksEmail: payoutAccount === "email", gateway: adapter.payouts }]
          : [],
      ));
  }

  /** @param now The moment. Payouts are prepared on the days that the store chose. */
  async runOnSchedule(now: Date = new Date()): Promise<void> {
    const { affiliates, identity } = this.deps.config;
    const today = dayIn(identity.timeZone, now);
    const isMonday = new Date(today).getUTCDay() === 1;
    const isDue = affiliates.payouts.schedule === "weekly" ? isMonday : today.endsWith("-01");
    if (this.methods.length > 0 && isDue) await this.prepare();
  }

  /**
   * Put the approved commissions together, one payout per affiliate and currency.
   *
   * @returns The payouts. They wait for an operator, unless the store pays by itself.
   */
  async prepare(): Promise<string[]> {
    const { changes, alerts, config } = this.deps;
    const { minimumAmount, automatic } = config.affiliates.payouts;
    const { ids, withoutMethod } = await changes.run(async (db) => {
      await lockKey(db, PAYOUTS_LOCK);
      const entries = await db
        .selectFrom("commission_entry as entry")
        .innerJoin("affiliate", "affiliate.id", "entry.affiliate_id")
        .selectAll("entry")
        .select(["affiliate.payout_provider", "affiliate.payout_ready_at"])
        .where("entry.status", "=", "APPROVED")
        .where("entry.payout_id", "is", null)
        .where("entry.is_held", "=", false)
        .execute();
      const groups = Map.groupBy(entries, (one) => `${one.affiliate_id}|${one.currency_code}`);
      const ids: string[] = [];
      const withoutMethod = new Set<string>();
      for (const group of groups.values()) {
        const [{ affiliate_id, currency_code, payout_provider: provider, payout_ready_at }] =
          group as [(typeof group)[number]];
        const amount = totalOf(group);
        if (amount <= 0 || amount < minimumAmount) continue;
        if (!payout_ready_at || !this.methods.some(({ name }) => name === provider)) {
          withoutMethod.add(affiliate_id);
          continue;
        }
        const id = newId("payout");
        await db
          .insertInto("affiliate_payout")
          .values({
            id,
            affiliate_id,
            provider: provider!,
            amount,
            currency_code,
            idempotency_key: id,
          })
          .execute();
        await db
          .updateTable("commission_entry")
          .set({ payout_id: id, updated_at: new Date() })
          .where("id", "=", anyOf(group.map((entry) => entry.id)))
          .execute();
        ids.push(id);
      }
      return { ids, withoutMethod };
    });
    for (const id of withoutMethod) await this.#askForMethod(id);
    if (ids.length === 0) return ids;
    if (automatic) await this.approve(ids, "automatic");
    else await alerts.raise("payoutsToApprove", { count: ids.length });
    return ids;
  }

  /** @param ids Payouts that wait. @param operatorId Who approves them. @returns Those that are sent. */
  async approve(ids: readonly string[], operatorId: string): Promise<string[]> {
    return this.deps.changes.run(async (db) => {
      const now = new Date();
      const approved = await db
        .updateTable("affiliate_payout")
        .set({ status: "APPROVED", approved_by: operatorId, approved_at: now, updated_at: now })
        .where("id", "=", anyOf(ids))
        .where("status", "=", "PENDING")
        .returning("id")
        .execute();
      await this.deps.queue.sendAll(db, sendPayout, approved);
      return approved.map(({ id }) => id);
    });
  }

  /** @param id A payout that was approved. */
  async send(id: string): Promise<void> {
    const { db } = this.deps;
    const payout = await db
      .selectFrom("affiliate_payout as payout")
      .innerJoin("affiliate", "affiliate.id", "payout.affiliate_id")
      .selectAll("payout")
      .select("affiliate.payout_account")
      .where("payout.id", "=", id)
      .where("payout.status", "=", "APPROVED")
      .executeTakeFirst();
    const gateway = payout && this.#gateway(payout.provider);
    if (!gateway || !payout.payout_account) return;
    try {
      const { providerRef, result } = await gateway.send({
        payoutId: id,
        idempotencyKey: payout.idempotency_key,
        amount: payout.amount,
        currencyCode: payout.currency_code,
        account: payout.payout_account,
      });
      await db
        .updateTable("affiliate_payout")
        .set({ status: "SENT", provider_ref: providerRef, updated_at: new Date() })
        .where("id", "=", id)
        .where("status", "=", "APPROVED")
        .execute();
      await this.#settle(id, result);
    } catch (error) {
      if (!(error instanceof PayoutRefusedError)) throw error;
      await this.#settle(id, { state: "FAILED", reason: error.reason });
    }
  }

  /** Ask where the payouts that were sent are, and send again those that could not be. */
  async follow(): Promise<void> {
    const { db, queue, logger } = this.deps;
    const open = await db
      .selectFrom("affiliate_payout")
      .select(["id", "status", "provider", "provider_ref"])
      .where("status", "in", ["APPROVED", "SENT"])
      .where("updated_at", "<", new Date(Date.now() - 30 * 60_000))
      .execute();
    const late = open.flatMap(({ id, status }) => (status === "APPROVED" ? [{ id }] : []));
    await queue.sendAll(db, sendPayout, late);
    for (const { id, provider, provider_ref } of open) {
      const gateway = provider_ref && this.#gateway(provider);
      if (!gateway) continue;
      try {
        await this.#settle(id, await gateway.getStatus(provider_ref));
      } catch (error) {
        logger.error(error, { doing: "Reading the state of a payout" });
      }
    }
  }

  /**
   * Read a message of a provider about a payout or an account.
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
    const webhook = await this.#gateway(provider)?.verifyWebhook(rawBody, headers);
    if (!webhook) return false;
    await this.deps.changes.run(async (db) => {
      if (!(await isFirstTime(db, `payout:${provider}`, webhook.externalEventId))) return;
      await this.#read(db, provider, webhook);
    });
    return true;
  }

  /**
   * Choose how an affiliate is paid.
   *
   * @param affiliateId The affiliate.
   * @param method The provider, and the email to pay when it asks for one.
   * @param locale The language of the page.
   * @returns The page of the provider where they finish, if there is one.
   */
  async choose(
    affiliateId: string,
    method: { provider: string; email?: string },
    locale: string,
  ): Promise<{ url: string | null }> {
    const { db, changes, links, emails, config } = this.deps;
    const chosen = this.methods.find(({ name }) => name === method.provider);
    if (!chosen) throw notAllowed("This payout method is not offered");
    const affiliate = await db
      .selectFrom("affiliate")
      .selectAll()
      .where("id", "=", affiliateId)
      .executeTakeFirst();
    if (!affiliate) throw notFound("Unknown affiliate");
    const isSame = affiliate.payout_provider === method.provider;
    const given = chosen.asksEmail ? method.email?.trim().toLowerCase() : undefined;
    const { account, ready, url } = await chosen.gateway.onboard(
      {
        id: affiliateId,
        email: affiliate.contact_email,
        account: given ?? (isSame ? affiliate.payout_account : null),
      },
      links.address(locale, "affiliates"),
    );
    await changes.run(async (transaction) => {
      await transaction
        .updateTable("affiliate")
        .set({
          ...{ payout_provider: method.provider, payout_account: account },
          ...{ payout_ready_at: ready ? new Date() : null, updated_at: new Date() },
        })
        .where("id", "=", affiliateId)
        .execute();
      if (isSame && affiliate.payout_account === account) return;
      // Whoever stole the session of an affiliate cannot change it without them knowing.
      await emails.send(transaction, {
        template: "affiliate_payout_method_changed",
        to: affiliate.contact_email,
        locale,
        idempotencyKey: `payout-method:${affiliateId}:${Date.now()}`,
        data: {
          store_name: config.identity.name,
          first_name: affiliate.display_name,
          provider: chosen.title,
          support_email: config.identity.supportEmail,
        },
      });
    });
    return { url };
  }

  /** @returns The last payouts, for the admin. */
  async list(limit = 200) {
    const titles = new Map(
      this.deps.adapters.list().map(({ definition }) => [definition.name, definition.title]),
    );
    const payouts = await this.deps.db
      .selectFrom("affiliate_payout as payout")
      .innerJoin("affiliate", "affiliate.id", "payout.affiliate_id")
      .selectAll("payout")
      .select("affiliate.display_name as affiliate")
      .orderBy("payout.created_at", "desc")
      .limit(limit)
      .execute();
    return payouts.map((payout) => ({
      ...payout,
      provider: titles.get(payout.provider) ?? payout.provider,
    }));
  }

  /** @param provider A payment module. @returns What pays with it, if the store has turned it on. */
  #gateway(provider: string): AffiliatePayoutGateway | undefined {
    return this.methods.find(({ name }) => name === provider)?.gateway;
  }

  /** @param db The transaction. @param provider Who sent the message. @param webhook What it says. */
  async #read(db: Db, provider: string, webhook: PayoutWebhook): Promise<void> {
    if (webhook.kind === "account") {
      const affiliates = db
        .updateTable("affiliate")
        .where("payout_provider", "=", provider)
        .where("payout_account", "=", webhook.account);
      await (
        webhook.ready
          ? affiliates.where("payout_ready_at", "is", null).set({ payout_ready_at: new Date() })
          : affiliates.set({ payout_ready_at: null })
      ).execute();
    } else if (webhook.kind === "payout") {
      const payout = await db
        .selectFrom("affiliate_payout")
        .select("id")
        .where("provider", "=", provider)
        .where("provider_ref", "=", webhook.providerRef)
        .executeTakeFirst();
      if (payout) await this.#settle(payout.id, webhook.result, db);
    }
  }

  /** @param id A payout. @param result Where it is. @param db A transaction, if there is one. */
  async #settle(id: string, result: PayoutState, db?: Db): Promise<void> {
    if (result.state === "PENDING") return;
    const isPaid = result.state === "PAID";
    const now = new Date();
    await this.deps.changes.run(async (transaction) => {
      const settled = await transaction
        .updateTable("affiliate_payout")
        .set({
          ...{ status: isPaid ? "PAID" : "FAILED", paid_at: isPaid ? now : null, updated_at: now },
          failure_reason: isPaid ? null : result.reason,
        })
        .where("id", "=", id)
        // One that was paid can still be sent back by the bank. One that failed is over.
        .where("status", "in", isPaid ? ["APPROVED", "SENT"] : ["APPROVED", "SENT", "PAID"])
        .returning("id")
        .executeTakeFirst();
      if (!settled) return;
      const entry: Partial<CommissionRecord> = isPaid
        ? { status: "PAID" }
        : { status: "APPROVED", payout_id: null };
      await transaction
        .updateTable("commission_entry")
        .set({ ...entry, updated_at: now })
        .where("payout_id", "=", id)
        .execute();
      if (!isPaid) {
        const { reason } = result;
        await this.deps.alerts.raise("payoutFailed", { id, reason }, transaction);
      }
    }, db);
  }

  /** @param affiliateId An affiliate who cannot be paid yet. They are asked once a month. */
  async #askForMethod(affiliateId: string): Promise<void> {
    const { db, emails, config, links } = this.deps;
    const affiliate = await db
      .selectFrom("affiliate")
      .select(["contact_email", "display_name"])
      .where("id", "=", affiliateId)
      .executeTakeFirstOrThrow();
    await emails.send(db, {
      template: "affiliate_payout_method_missing",
      to: affiliate.contact_email,
      locale: config.defaultLocale,
      idempotencyKey: `payout-method-missing:${affiliateId}:${new Date().toISOString().slice(0, 7)}`,
      data: {
        store_name: config.identity.name,
        first_name: affiliate.display_name,
        portal_url: links.address(config.defaultLocale, "affiliates"),
      },
    });
  }
}

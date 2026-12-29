import type { EmailTemplate, StoreConfig } from "@moduler/config";
import type { Selectable } from "kysely";
import { readProductTexts, textOf } from "../catalog/index.js";
import type { Emails } from "../emails/index.js";
import { anyOf, type Db } from "../platform/database.js";
import type { SignedLinks } from "../platform/links.js";
import { moneyText } from "../platform/money.js";
import type { SubscriptionTable } from "./tables.js";

export type SubscriptionRecord = Selectable<SubscriptionTable>;

interface Dependencies {
  emails: Pick<Emails, "send">;
  links: Pick<SignedLinks, "link">;
  config: Pick<StoreConfig, "identity" | "defaultLocale" | "links">;
}

/** Writes to the customers about their subscriptions. */
export class SubscriptionNotices {
  /** @param deps The emails and the links. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Send a notice, once for its key.
   *
   * @param db The transaction that it follows.
   * @param template What it says.
   * @param subscription The subscription.
   * @param key What makes it unique.
   * @param extra What it shows besides the subscription.
   */
  async send(
    db: Db,
    template: Extract<EmailTemplate, `subscription_${string}`>,
    subscription: SubscriptionRecord,
    key: string,
    extra: Record<string, unknown> & { amount?: number } = {},
  ): Promise<void> {
    const { emails, links, config } = this.deps;
    const customer = await db
      .selectFrom("customer")
      .select(["email", "first_name", "locale"])
      .where("id", "=", subscription.customer_id)
      .executeTakeFirstOrThrow();
    const locale = customer.locale ?? config.defaultLocale;
    const { variant_id, quantity, currency_code: currency } = subscription;
    const amount = extra.amount ?? subscription.amount;
    const titles = await readTitles(db, [variant_id], locale, config.defaultLocale);
    await emails.send(db, {
      template,
      to: customer.email,
      locale,
      idempotencyKey: `${template}:${key}`,
      data: {
        ...{ store_name: config.identity.name, first_name: customer.first_name },
        items: [{ title: titles.get(variant_id) ?? "", quantity }],
        ...{ amount, amount_text: moneyText(amount, currency, locale), currency },
        ...{ interval_days: subscription.interval_days, renewal_on: subscription.next_renewal_on },
        manage_url: links.link(
          locale,
          "subscription",
          "subscription",
          subscription.id,
          config.links.subscriptionDays,
        ),
        ...extra,
      },
    });
  }
}

/**
 * Read what the products of some variants are called, also of those that are not sold any more.
 *
 * @param db The database.
 * @param variantIds The variants.
 * @param locale The language of the reader.
 * @param defaultLocale The language of the store.
 * @returns The titles, by variant.
 */
export async function readTitles(
  db: Db,
  variantIds: readonly string[],
  locale: string,
  defaultLocale: string,
): Promise<ReadonlyMap<string, string>> {
  if (variantIds.length === 0) return new Map();
  const variants = await db
    .selectFrom("variant")
    .select(["id", "product_id"])
    .where("id", "=", anyOf(variantIds))
    .execute();
  const texts = await readProductTexts(
    db,
    variants.map(({ product_id }) => product_id),
  );
  return new Map(
    variants.map(({ id, product_id }) => [
      id,
      textOf(texts.get(product_id) ?? {}, "title", locale, defaultLocale) ?? "",
    ]),
  );
}

import {
  anyOf,
  type CoreServices,
  moneyText,
  type OwnDb,
  readProductTexts,
  type Selectable,
  textOf,
} from "@moduler/sdk/feature";
import type { z } from "@moduler/sdk";
import type { SubscriptionEmail } from "./emails.ts";
import type { settings } from "./settings.ts";
import type { SubscriptionTable, SubscriptionTables } from "./tables.ts";

export type SubscriptionRecord = Selectable<SubscriptionTable>;
type Db = OwnDb<SubscriptionTables>;

/** What the link of an email gives: whoever has it may skip, cancel or pay. */
export const MANAGE = "subscription";

interface Dependencies extends Pick<CoreServices, "emails" | "links" | "config"> {
  settings: z.output<typeof settings>;
}

/** Writes to the customers about their subscriptions. */
export class SubscriptionNotices {
  private readonly deps: Dependencies;

  /** @param deps The emails and the links. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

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
    template: SubscriptionEmail,
    subscription: SubscriptionRecord,
    key: string,
    extra: Record<string, unknown> & { amount?: number } = {},
  ): Promise<void> {
    const { emails, links, config, settings } = this.deps;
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
        manage_url: links.link(locale, "subscription", MANAGE, subscription.id, settings.linkDays),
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

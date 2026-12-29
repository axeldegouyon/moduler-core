import type { CodeRefusal } from "@moduler/config/shop";
import type { Selectable } from "kysely";
import { anyOf, type Db } from "../platform/database.js";
import type { PromotionCodeTable, PromotionTable } from "./tables.js";

export type PromotionRecord = Selectable<PromotionTable>;
export type PromotionCodeRecord = Selectable<PromotionCodeTable>;

/** A promotion, with what it is limited to. */
export interface PromotionRule extends PromotionRecord {
  /** Empty for the whole store. */
  products: string[];
  categories: string[];
}

/** What a cart may use. */
export interface CartPromotions {
  /** Those that need no code, the oldest first. */
  automatic: PromotionRule[];
  /** The code of the cart, and what it gives. */
  code: { row: PromotionCodeRecord; rule: PromotionRule } | null;
}

/** What a promotion looks at. */
interface Circumstances {
  now: Date;
  currency: string;
  /** The price of the items without any discount. */
  subtotal: number;
}

/**
 * Read what may lower the price of a cart.
 *
 * @param db The database.
 * @param codeId The code of the cart, if it has one.
 * @returns The promotions, whether their conditions are met or not.
 */
export async function readPromotions(db: Db, codeId: string | null): Promise<CartPromotions> {
  const code = codeId
    ? await db.selectFrom("promotion_code").selectAll().where("id", "=", codeId).executeTakeFirst()
    : undefined;
  const rules = await db
    .selectFrom("promotion")
    .selectAll()
    .where((row) =>
      row.or([
        row.and([row("is_automatic", "=", true), row("status", "=", "ACTIVE")]),
        ...(code ? [row("id", "=", code.promotion_id)] : []),
      ]),
    )
    .orderBy("created_at")
    .orderBy("id")
    .execute();
  if (rules.length === 0) return { automatic: [], code: null };
  const targets = await db
    .selectFrom("promotion_target")
    .select(["promotion_id", "product_id", "category_id"])
    .where("promotion_id", "=", anyOf(rules.map(({ id }) => id)))
    .execute();
  const all = rules.map((rule): PromotionRule => {
    const own = targets.filter(({ promotion_id }) => promotion_id === rule.id);
    return {
      ...rule,
      products: own.flatMap(({ product_id }) => product_id ?? []),
      categories: own.flatMap(({ category_id }) => category_id ?? []),
    };
  });
  const rule = all.find(({ id }) => id === code?.promotion_id);
  return {
    automatic: all.filter((one) => one.is_automatic && one.status === "ACTIVE"),
    code: code && rule ? { row: code, rule } : null,
  };
}

/**
 * Say why a promotion does not apply at this moment.
 *
 * @param rule The promotion.
 * @param circumstances The cart.
 * @returns The reason, or null when it applies.
 */
export function refusalOf(
  rule: PromotionRecord,
  { now, currency, subtotal }: Circumstances,
): CodeRefusal | null {
  if (rule.status !== "ACTIVE") return "UNKNOWN";
  if (rule.starts_at && rule.starts_at > now) return "NOT_STARTED";
  if (rule.ends_at && rule.ends_at <= now) return "EXPIRED";
  if (rule.usage_limit !== null && rule.used >= rule.usage_limit) return "USED_UP";
  if (rule.kind === "FIXED" && rule.currency_code !== currency) return "NOT_APPLICABLE";
  if (rule.minimum_amount !== null) {
    if (rule.minimum_currency !== currency || subtotal < rule.minimum_amount) {
      return "NOT_APPLICABLE";
    }
  }
  return null;
}

/**
 * Say why a code does not apply at this moment.
 *
 * @param code The code and its promotion.
 * @param circumstances The cart.
 * @param email Who buys. Before the checkout nobody knows it yet: the code is checked again with
 *   the order.
 * @returns The reason, or null when it applies.
 */
export function codeRefusalOf(
  { row, rule }: NonNullable<CartPromotions["code"]>,
  circumstances: Circumstances,
  email: string | null,
): CodeRefusal | null {
  if (row.expires_at && row.expires_at <= circumstances.now) return "EXPIRED";
  if (row.usage_limit !== null && row.used >= row.usage_limit) return "USED_UP";
  if (row.recipient_email && email && row.recipient_email !== email) return "OTHER_EMAIL";
  return refusalOf(rule, circumstances);
}

/**
 * Tell whether a promotion concerns a product.
 *
 * @param rule The promotion.
 * @param product The product and its categories.
 * @returns True without any limit too.
 */
export function concerns(
  { products, categories }: PromotionRule,
  product: { id: string; categories: readonly string[] },
): boolean {
  if (products.length + categories.length === 0) return true;
  return products.includes(product.id) || product.categories.some((id) => categories.includes(id));
}

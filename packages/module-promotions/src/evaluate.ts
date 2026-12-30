import {
  anyOf,
  type CartOffer,
  type DiscountRequest,
  type OwnDb,
  type Selectable,
} from "@moduler/core/module";
import type { CodeRefusal } from "@moduler/sdk/shop";
import type { PromotionCodeTable, PromotionTable, PromotionTables } from "./tables.ts";

type Db = OwnDb<PromotionTables>;

export type PromotionRecord = Selectable<PromotionTable>;
export type PromotionCodeRecord = Selectable<PromotionCodeTable>;

/** A promotion, with what it is limited to. */
interface PromotionRule extends PromotionRecord {
  /** Empty for the whole store. */
  products: string[];
  categories: string[];
}

/** What a cart may use. */
interface CartPromotions {
  /** Those that need no code, the oldest first. */
  automatic: PromotionRule[];
  /** The code of the cart, and what it gives. */
  code: { row: PromotionCodeRecord; rule: PromotionRule } | null;
}

/** What a promotion looks at. */
type Circumstances = Pick<DiscountRequest, "now" | "currency" | "subtotal">;

/**
 * Tell what the promotions take off a cart: the automatic ones first, then the code on what is
 * left.
 *
 * @param db The database.
 * @param cart The cart.
 * @returns The offers, and why the code does not apply when it is one of a promotion.
 */
export async function discountsOf(
  db: Db,
  cart: DiscountRequest,
): Promise<{ offers: CartOffer[]; refusal?: CodeRefusal | null }> {
  const { automatic, code } = await readPromotions(db, cart.code);
  const refusal = code ? codeRefusalOf(code, cart, cart.email) : undefined;
  const rules = automatic.filter(
    (rule) => rule.id !== code?.rule.id && refusalOf(rule, cart) === null,
  );
  const chosen = code && !refusal ? [...rules, code.rule] : rules;
  const categories = await readCategories(db, chosen, cart);
  return {
    offers: chosen.map((rule) => ({
      ...{ id: rule.id, name: rule.name, kind: rule.kind, value: rule.value },
      ...{ appliesTo: rule.applies_to, isCoded: rule.id === code?.rule.id },
      ...(isLimited(rule) && {
        lineIds: cart.lines.flatMap(({ id, product_id }) =>
          concerns(rule, product_id, categories.get(product_id) ?? []) ? [id] : [],
        ),
      }),
    })),
    ...(refusal !== undefined && { refusal }),
  };
}

/** @param rule A promotion. @returns Whether it is only for some products. */
const isLimited = ({ products, categories }: PromotionRule): boolean =>
  products.length + categories.length > 0;

/**
 * Read the categories of the products of a cart, only when a promotion looks at them.
 *
 * @param db The database.
 * @param rules The promotions.
 * @param cart The cart.
 * @returns The categories, by product.
 */
async function readCategories(
  db: Db,
  rules: readonly PromotionRule[],
  { lines }: Pick<DiscountRequest, "lines">,
): Promise<ReadonlyMap<string, string[]>> {
  if (!rules.some(({ categories }) => categories.length > 0)) return new Map();
  const rows = await db
    .selectFrom("product_category")
    .select(["product_id", "category_id"])
    .where("product_id", "=", anyOf([...new Set(lines.map(({ product_id }) => product_id))]))
    .execute();
  const groups = Map.groupBy(rows, ({ product_id }) => product_id);
  return new Map(
    [...groups].map(([id, own]) => [id, own.map(({ category_id }) => category_id)] as const),
  );
}

/**
 * Read what may lower the price of a cart.
 *
 * @param db The database.
 * @param text The code of the cart, if it has one.
 * @returns The promotions, whether their conditions are met or not.
 */
async function readPromotions(db: Db, text: string | null): Promise<CartPromotions> {
  const code = text
    ? await db.selectFrom("promotion_code").selectAll().where("code", "=", text).executeTakeFirst()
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
function refusalOf(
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
function codeRefusalOf(
  { row, rule }: NonNullable<CartPromotions["code"]>,
  circumstances: Circumstances,
  email: string | null,
): CodeRefusal | null {
  if (row.expires_at && row.expires_at <= circumstances.now) return "EXPIRED";
  if (row.usage_limit !== null && row.used >= row.usage_limit) return "USED_UP";
  if (row.recipient_email && email && row.recipient_email !== email) return "OTHER_EMAIL";
  return refusalOf(rule, circumstances);
}

/** @param rule A promotion. @param productId A product. @param own Its categories. @returns Whether the promotion is for it. */
const concerns = (
  { products, categories }: PromotionRule,
  productId: string,
  own: readonly string[],
): boolean => products.includes(productId) || own.some((id) => categories.includes(id));

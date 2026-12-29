import {
  type RegionSetup,
  roundMoney,
  type StoreConfig,
  subscriptionPrice,
  translationFor,
} from "@moduler/config";
import type { CodeRefusal } from "@moduler/config/shop";
import { type LineComponent, readSoldVariants, textOf } from "../catalog/index.js";
import type { Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import { vatRateOf } from "../platform/money.js";
import { readPrices, unitPrice } from "../prices/index.js";
import {
  type CartPromotions,
  codeRefusalOf,
  concerns,
  type PromotionRule,
  readPromotions,
  refusalOf,
} from "../promotions/index.js";
import type { ShippingQuote, ShippingQuotes } from "../supply/index.js";
import { discountOf, vatInside } from "./amounts.js";

/** What someone wants to buy. */
export interface CartContent {
  region_id: string;
  locale: string;
  /** Who buys, for the codes that belong to one person. */
  email: string | null;
  /** Where it goes. Until it is known, the VAT is the one of the first country of the region. */
  country_code: string | null;
  lines: readonly {
    id: string;
    variant_id: string;
    quantity: number;
    /** Set when the price was agreed before, as for a renewal. */
    unit_price: number | null;
    interval_days: number | null;
  }[];
  /** The method that was chosen, by its id or its code. */
  shipping_method?: string | null;
  /** Take the cheapest method when the chosen one is not offered any more. */
  needsShipping?: boolean;
  promotion_code_id: string | null;
}

/** A line, with everything that its order keeps. */
export interface PricedLine {
  id: string;
  product_id: string;
  variant_id: string;
  /** The last part of the address of the product. */
  path: string;
  title: string;
  variant_title: string;
  sku: string | null;
  image_url: string | null;
  /** What one unit weighs, and what it is made of when it is a bundle. */
  weight_g: number;
  components: LineComponent[];
  quantity: number;
  interval_days: number | null;
  unit_price: number;
  discount_total: number;
  vat_rate: number;
  tax_total: number;
  /** What the line costs, after the discounts. */
  total: number;
}

/** What a cart costs, with everything that its order keeps. */
export interface PricedCart {
  region: RegionSetup;
  currency_code: string;
  country_code: string;
  lines: PricedLine[];
  /** The ways to ship it, the cheapest first; none without an address. */
  quotes: ShippingQuote[];
  shipping: {
    quote: ShippingQuote;
    amount: number;
    discount_total: number;
    vat_rate: number;
    tax_total: number;
    total: number;
  } | null;
  /** What each promotion took off. */
  discounts: {
    promotion_id: string;
    promotion_code_id: string | null;
    name: string;
    code: string | null;
    amount: number;
  }[];
  code: { id: string; code: string; affiliate_id: string | null } | null;
  /** Why the code of the cart does not apply. */
  code_refusal: CodeRefusal | null;
  item_total: number;
  discount_total: number;
  shipping_total: number;
  tax_total: number;
  total: number;
}

interface Dependencies {
  db: Db;
  quotes: ShippingQuotes;
  config: Pick<StoreConfig, "regions" | "defaultLocale" | "subscriptions">;
}

/**
 * The one place that computes what a cart costs. The page of the cart, the checkout, the purchases
 * in one click and the subscriptions all ask it, so they cannot disagree. It writes nothing.
 */
export class CartPricing {
  /** @param deps The database, the shipping and the settings. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Compute what a cart costs at this moment.
   *
   * @param cart What someone wants to buy. A line that is not sold any more is left out.
   * @param db A transaction, if there is one.
   * @param now The moment.
   * @returns The amounts. The lines and the shipping always add up to the total.
   */
  async price(
    cart: CartContent,
    db: Db = this.deps.db,
    now: Date = new Date(),
  ): Promise<PricedCart> {
    const region = this.deps.config.regions.find(({ id }) => id === cart.region_id);
    if (!region) throw notFound("The store does not sell in this region any more");
    const { currency } = region;
    const country = region.countries.includes(cart.country_code ?? "")
      ? cart.country_code!
      : region.countries[0]!;
    const promotions = await readPromotions(db, cart.promotion_code_id);
    const items = await this.#items(db, cart, { region, country, promotions, now });
    const subtotal = sum(
      items.map(({ line }) => line.unit_price * line.quantity),
      currency,
    );
    const { applied, code_refusal } = choose(promotions, cart.email, { now, currency, subtotal });
    const discounts = new Map(applied.map((rule) => [rule.id, 0]));
    const take = (rule: PromotionRule, amounts: readonly number[]) => {
      const off = discountOf(amounts, rule, currency);
      discounts.set(rule.id, sum([discounts.get(rule.id)!, ...off], currency));
      return off;
    };
    for (const rule of applied.filter(({ applies_to }) => applies_to === "ITEMS")) {
      const off = take(
        rule,
        items.map(({ line, categories }) =>
          concerns(rule, { id: line.product_id, categories }) ? line.total : 0,
        ),
      );
      items.forEach(({ line }, index) => {
        line.discount_total = roundMoney(line.discount_total + off[index]!, currency);
        line.total = roundMoney(line.total - off[index]!, currency);
      });
    }
    const lines = items.map(({ line }) => line);
    const item_total = sum(
      lines.map(({ total }) => total),
      currency,
    );
    const quotes = cart.country_code
      ? await this.deps.quotes.available(
          {
            countryCode: country,
            currencyCode: currency,
            weightG: lines.reduce((all, line) => all + line.weight_g * line.quantity, 0),
            total: item_total,
          },
          db,
          now,
        )
      : [];
    const quote =
      quotes.find(
        ({ methodId, methodCode }) =>
          methodId === cart.shipping_method || methodCode === cart.shipping_method,
      ) ?? (cart.needsShipping ? quotes[0] : undefined);
    const shipping = quote && {
      quote,
      amount: quote.price,
      discount_total: 0,
      // The shipping follows what it carries: the highest of its rates never declares too little.
      vat_rate: Math.max(0, ...lines.map(({ vat_rate }) => vat_rate)),
      tax_total: 0,
      total: quote.price,
    };
    for (const rule of applied.filter(({ applies_to }) => applies_to === "SHIPPING")) {
      if (!shipping) continue;
      const [off = 0] = take(rule, [shipping.total]);
      shipping.discount_total = roundMoney(shipping.discount_total + off, currency);
      shipping.total = roundMoney(shipping.total - off, currency);
    }
    const parts = [...lines, ...(shipping ? [shipping] : [])];
    const taxes = vatInside(
      parts.map(({ total, vat_rate }) => ({ total, rate: vat_rate })),
      currency,
    );
    parts.forEach((part, index) => (part.tax_total = taxes[index]!));
    const code = promotions.code;
    // A code that takes nothing off is told as such, or its last use would be lost for nothing.
    const isCodeIdle = Boolean(code && !code_refusal && !discounts.get(code.rule.id));
    const isWaiting = code?.rule.applies_to === "SHIPPING" && !shipping;
    const isUsed = Boolean(code && !code_refusal && (!isCodeIdle || isWaiting));
    return {
      region,
      currency_code: currency,
      country_code: country,
      lines,
      quotes,
      shipping: shipping ?? null,
      discounts: applied.flatMap((rule) => {
        const amount = discounts.get(rule.id)!;
        if (amount === 0) return [];
        const own = code?.rule.id === rule.id ? code.row : null;
        return [
          {
            promotion_id: rule.id,
            promotion_code_id: own?.id ?? null,
            name: rule.name,
            code: own?.code ?? null,
            amount,
          },
        ];
      }),
      code:
        code && isUsed
          ? { id: code.row.id, code: code.row.code, affiliate_id: code.row.affiliate_id }
          : null,
      code_refusal: code && !isUsed ? (code_refusal ?? "NOT_APPLICABLE") : null,
      item_total,
      discount_total: sum(
        parts.map(({ discount_total }) => discount_total),
        currency,
      ),
      shipping_total: shipping?.total ?? 0,
      tax_total: sum(taxes, currency),
      total: sum([item_total, shipping?.total ?? 0], currency),
    };
  }

  /** @param db The database. @param cart What someone wants. @param about What the prices depend on. @returns The lines that can be sold, before any discount. */
  async #items(
    db: Db,
    cart: CartContent,
    about: { region: RegionSetup; country: string; promotions: CartPromotions; now: Date },
  ): Promise<{ line: PricedLine; categories: string[] }[]> {
    if (cart.lines.length === 0) return [];
    const { region, country, promotions, now } = about;
    const { config } = this.deps;
    const variantIds = cart.lines.map(({ variant_id }) => variant_id);
    const rules = [...promotions.automatic, ...(promotions.code ? [promotions.code.rule] : [])];
    const [variants, prices] = await Promise.all([
      readSoldVariants(
        db,
        variantIds,
        rules.some((rule) => rule.categories.length > 0),
      ),
      readPrices(db, variantIds, region.currency, now),
    ]);
    return cart.lines.flatMap(({ id, variant_id, quantity, unit_price, interval_days }) => {
      const variant = variants.find((one) => one.id === variant_id);
      const known = prices.get(variant_id);
      if (!variant || (!known && unit_price === null)) return [];
      const { discountPercent } = config.subscriptions;
      const today = known ? unitPrice(known, quantity) : 0;
      const price =
        unit_price ??
        (interval_days ? subscriptionPrice(today, region.currency, discountPercent) : today);
      const { components, texts } = variant;
      const read = (field: "title" | "path") =>
        textOf(texts, field, cart.locale, config.defaultLocale) ?? variant.product_id;
      return [
        {
          categories: variant.categories,
          line: {
            id,
            product_id: variant.product_id,
            variant_id,
            path: read("path"),
            title: read("title"),
            variant_title: translationFor(variant.translations, cart.locale) ?? variant.title,
            sku: variant.sku,
            image_url: variant.image_url,
            weight_g:
              variant.weight_g ??
              components.reduce((all, part) => all + (part.weight_g ?? 0) * part.quantity, 0),
            components: components.map(({ weight_g: _weight, ...part }) => part),
            quantity,
            interval_days,
            unit_price: price,
            discount_total: 0,
            vat_rate: vatRateOf(region, country, variant.vat_class),
            tax_total: 0,
            total: roundMoney(price * quantity, region.currency),
          },
        },
      ];
    });
  }
}

/**
 * Choose the promotions that apply: the automatic ones first, then the code on what is left.
 *
 * @param promotions Those that may.
 * @param email Who buys.
 * @param cart What they look at.
 * @returns The promotions, and why the code is not among them.
 */
function choose(
  { automatic, code }: CartPromotions,
  email: string | null,
  cart: Parameters<typeof refusalOf>[1],
): { applied: PromotionRule[]; code_refusal: CodeRefusal | null } {
  const code_refusal = code && codeRefusalOf(code, cart, email);
  const applied = automatic.filter(
    (rule) => rule.id !== code?.rule.id && refusalOf(rule, cart) === null,
  );
  return { applied: code && !code_refusal ? [...applied, code.rule] : applied, code_refusal };
}

/** @param amounts Amounts. @param currency Their currency. @returns Their sum, without the dust of binary numbers. */
const sum = (amounts: readonly number[], currency: string): number =>
  roundMoney(
    amounts.reduce((total, one) => total + one, 0),
    currency,
  );

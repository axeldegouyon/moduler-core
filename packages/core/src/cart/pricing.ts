import {
  countryIn,
  countryOf,
  type RegionSetup,
  roundMoney,
  type StoreConfig,
  translationFor,
} from "@moduler/contracts";
import type { Choices, CodeRefusal } from "@moduler/contracts/shop";
import { type LineComponent, readSoldVariants, textOf } from "../catalog/index.js";
import type { CartOffer, DeliveryOption, DiscountRequest, Hooks, Kinds } from "../kernel/index.js";
import type { Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import { vatRateOf } from "../platform/money.js";
import { readPrices, unitPrice } from "../prices/index.js";
import { discountOf, vatInside } from "./amounts.js";

/** What someone wants to buy. */
export interface CartContent {
  region_id: string;
  locale: string;
  /** Who buys, for the codes that belong to one person. */
  email: string | null;
  /**
   * Where it goes. Until it is known, the prices and the VAT are those of the country of the page,
   * or of the first one of the region.
   */
  country_code: string | null;
  lines: readonly {
    id: string;
    variant_id: string;
    quantity: number;
    /** Set when the price was agreed before, as for a renewal. */
    unit_price: number | null;
    /** What was chosen for the modules, by their name. */
    choices: Choices;
  }[];
  /** The method that was chosen, by its id or its code. */
  shipping_method?: string | null;
  /** Take the cheapest method when the chosen one is not offered any more. */
  needsShipping?: boolean;
  code: string | null;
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
  /** The module that sells it. */
  kind: string;
  /** What it is made of when it is a bundle. */
  components: LineComponent[];
  quantity: number;
  choices: Choices;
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
  quotes: DeliveryOption[];
  shipping: {
    quote: DeliveryOption;
    amount: number;
    discount_total: number;
    vat_rate: number;
    tax_total: number;
    total: number;
  } | null;
  /** What each offer took off, and the module that it comes from. */
  discounts: {
    source: string;
    source_id: string;
    name: string;
    code: string | null;
    amount: number;
  }[];
  /** The code of the cart, when it applies. */
  code: string | null;
  /** Why it does not. */
  code_refusal: CodeRefusal | null;
  item_total: number;
  discount_total: number;
  shipping_total: number;
  tax_total: number;
  total: number;
}

interface Dependencies {
  db: Db;
  kinds: Pick<Kinds, "deliveries" | "delivered" | "isOn">;
  hooks: Pick<Hooks, "call" | "isOn">;
  config: Pick<StoreConfig, "regions" | "defaultRegion" | "defaultLocale" | "prices">;
}

/** An offer, and the module that makes it. */
type OwnedOffer = CartOffer & { source: string };

/**
 * The one place that computes what a cart costs. The page of the cart, the checkout, the purchases
 * in one click and the charges of the modules all ask it, so they cannot disagree. It writes
 * nothing.
 */
export class CartPricing {
  /** @param deps The database, the kinds of products, the modules and the settings. */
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
    const country = countryIn(region.countries, cart.country_code, countryOf(cart.locale));
    const lines = await this.#lines(db, cart, { region, country, now });
    const { offers, refusal } = await this.#offers(db, {
      ...{ code: cart.code, email: cart.email, currency, now },
      subtotal: sum(
        lines.map(({ total }) => total),
        currency,
      ),
      lines: lines.map(({ id, product_id, quantity, total }) => ({
        ...{ id, product_id, quantity, total },
      })),
    });
    const taken = offers.map(() => 0);
    const take = (index: number, amounts: readonly number[]) => {
      const off = discountOf(amounts, offers[index]!, currency);
      taken[index] = sum([taken[index]!, ...off], currency);
      return off;
    };
    for (const [index, { appliesTo, lineIds }] of offers.entries()) {
      if (appliesTo !== "ITEMS") continue;
      const concerned = lines.map(({ id, total }) =>
        !lineIds || lineIds.includes(id) ? total : 0,
      );
      take(index, concerned).forEach((off, position) => {
        const line = lines[position]!;
        line.discount_total = roundMoney(line.discount_total + off, currency);
        line.total = roundMoney(line.total - off, currency);
      });
    }
    const item_total = sum(
      lines.map(({ total }) => total),
      currency,
    );
    const quotes = cart.country_code
      ? await this.deps.kinds.deliveries(db, {
          ...{ countryCode: country, currencyCode: currency, now, total: item_total, lines },
        })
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
      vat_rate: Math.max(0, ...this.deps.kinds.delivered(lines).map(({ vat_rate }) => vat_rate)),
      tax_total: 0,
      total: quote.price,
    };
    for (const [index, { appliesTo }] of offers.entries()) {
      if (appliesTo !== "SHIPPING" || !shipping) continue;
      const [off = 0] = take(index, [shipping.total]);
      shipping.discount_total = roundMoney(shipping.discount_total + off, currency);
      shipping.total = roundMoney(shipping.total - off, currency);
    }
    const parts = [...lines, ...(shipping ? [shipping] : [])];
    const taxes = vatInside(
      parts.map(({ total, vat_rate }) => ({ total, rate: vat_rate })),
      currency,
    );
    parts.forEach((part, index) => (part.tax_total = taxes[index]!));
    // A code that takes nothing off is told as such, or its last use would be lost for nothing.
    const coded = offers.flatMap((offer, index) => (offer.isCoded ? [{ ...offer, index }] : []));
    const isIdle =
      coded.length > 0 &&
      coded.every(
        ({ appliesTo, index }) => taken[index] === 0 && (appliesTo === "ITEMS" || shipping),
      );
    const code_refusal = refusal ?? (isIdle ? "NOT_APPLICABLE" : null);
    return {
      region,
      currency_code: currency,
      country_code: country,
      lines,
      quotes,
      shipping: shipping ?? null,
      discounts: offers.flatMap(({ source, id, name, isCoded }, index) =>
        taken[index]! > 0
          ? [
              {
                source,
                source_id: id,
                name,
                code: isCoded ? cart.code : null,
                amount: taken[index]!,
              },
            ]
          : [],
      ),
      code: code_refusal ? null : cart.code,
      code_refusal,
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

  /**
   * Ask the modules what they take off a cart.
   *
   * @param db The database.
   * @param request The cart.
   * @returns The offers, those that need the code last, and why the code does not apply. One module
   *   that refuses it is enough: another one only knows it for its own reasons.
   */
  async #offers(
    db: Db,
    request: DiscountRequest,
  ): Promise<{ offers: OwnedOffer[]; refusal: CodeRefusal | null }> {
    const answers =
      request.lines.length > 0 ? await this.deps.hooks.call("cart.discounts", db, request) : [];
    const refusals = answers.map(({ answer }) => answer.refusal).filter((one) => one !== undefined);
    // Without a line nothing was asked: the code may still be good.
    const isUnknown = request.code && refusals.length === 0 && request.lines.length > 0;
    const refusal = isUnknown ? "UNKNOWN" : (refusals.find((one) => one !== null) ?? null);
    const offers = answers
      .flatMap(({ module, answer }) =>
        answer.offers.map((offer): OwnedOffer => ({ ...offer, source: module })),
      )
      .filter(({ isCoded }) => !isCoded || !refusal);
    return { offers: offers.sort((a, b) => Number(a.isCoded) - Number(b.isCoded)), refusal };
  }

  /**
   * @param db The database.
   * @param cart What someone wants.
   * @param about What the prices depend on.
   * @returns The lines that can be sold, before any discount.
   */
  async #lines(
    db: Db,
    cart: CartContent,
    about: { region: RegionSetup; country: string; now: Date },
  ): Promise<PricedLine[]> {
    if (cart.lines.length === 0) return [];
    const { region, country, now } = about;
    const { currency } = region;
    const { config, hooks, kinds } = this.deps;
    const variantIds = cart.lines.map(({ variant_id }) => variant_id);
    const [variants, prices] = await Promise.all([
      readSoldVariants(db, variantIds),
      readPrices(db, config, variantIds, { currency, country }, now),
    ]);
    const wanted = cart.lines.flatMap((line) => {
      const variant = variants.find(({ id }) => id === line.variant_id);
      // Without the module that sells it, or one that was chosen with it, it cannot be delivered.
      if (!variant || !kinds.isOn(variant.kind)) return [];
      if (!Object.keys(line.choices).every((module) => hooks.isOn(module))) return [];
      const known = prices.get(line.variant_id);
      return [{ line, variant, today: known ? unitPrice(known, line.quantity) : null }];
    });
    const open = wanted.filter(({ line }) => line.unit_price === null);
    const answers = await hooks.call("cart.prices", db, {
      ...{ currency, now },
      lines: open.map(({ line: { id, variant_id, quantity, choices }, today }) => ({
        ...{ id, variant_id, quantity, unit_price: today, choices },
      })),
    });
    const own = new Map(answers.flatMap(({ answer }) => [...answer]));
    return wanted.flatMap(({ line, variant, today }): PricedLine[] => {
      const { id, variant_id, quantity, choices } = line;
      const price = line.unit_price ?? own.get(id) ?? today;
      if (price === null) return [];
      const { components, texts } = variant;
      const read = (field: "title" | "path") =>
        textOf(texts, field, cart.locale, config.defaultLocale) ?? variant.product_id;
      return [
        {
          id,
          product_id: variant.product_id,
          variant_id,
          path: read("path"),
          title: read("title"),
          variant_title: translationFor(variant.translations, cart.locale) ?? variant.title,
          sku: variant.sku,
          image_url: variant.image_url,
          ...{ kind: variant.kind, components },
          quantity,
          choices,
          unit_price: price,
          discount_total: 0,
          vat_rate: vatRateOf(region, country, variant.vat_class),
          tax_total: 0,
          total: roundMoney(price * quantity, currency),
        },
      ];
    });
  }
}

/** @param amounts Amounts. @param currency Their currency. @returns Their sum, without the dust of binary numbers. */
const sum = (amounts: readonly number[], currency: string): number =>
  roundMoney(
    amounts.reduce((total, one) => total + one, 0),
    currency,
  );

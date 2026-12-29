import { regionOf, roundMoney, type StoreConfig } from "@moduler/config";
import type { Cart, CodeRefusal, DeliveryMethod, ShippingOption } from "@moduler/config/shop";
import { type Selectable, sql } from "kysely";
import type { Address } from "../platform/address.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, json } from "../platform/database.js";
import { conflict, invalid, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { readStock } from "../stock/index.js";
import type { ShippingQuote } from "../supply/index.js";
import type { CartPricing, PricedCart } from "./pricing.js";
import type { CartLineTable, CartTable } from "./tables.js";

/** Nobody buys as many different things; a robot would. */
const MAX_LINES = 100;
const MAX_QUANTITY = 10_000;

export type CartRecord = Selectable<CartTable>;
export type CartLineRecord = Selectable<CartLineTable>;

/** Who opens a cart. */
export interface CartOwner {
  customer_id?: string | null;
  email?: string | null;
  /** Names the visitor in the statistics. */
  subject_id?: string | null;
  user_agent?: string | null;
}

/** What a customer writes at the checkout. What is not given is kept. */
export interface CartDetails {
  email?: string;
  shipping_address?: Address;
  /** Null: the same as the delivery. */
  billing_address?: Address | null;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  pricing: CartPricing;
  config: Pick<
    StoreConfig,
    "regions" | "defaultRegion" | "locales" | "shipping" | "promotions" | "flags"
  >;
}

/** The carts. Nothing in them is an amount: a cart is priced each time that it is read. */
export class Carts {
  /** @param deps The database, the prices and the settings. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Open an empty cart.
   *
   * @param locale The language of the page, which gives the region too.
   * @param owner Who opens it.
   * @param kind Where it comes from.
   * @returns Its id.
   */
  async create(
    locale: string,
    owner: CartOwner = {},
    kind: CartRecord["kind"] = "STORE",
  ): Promise<string> {
    const region = regionOf(this.deps.config, locale);
    const id = newId("cart");
    await this.deps.db
      .insertInto("cart")
      .values({
        ...{ id, kind, region_id: region.id, currency_code: region.currency, locale },
        customer_id: owner.customer_id ?? null,
        email: owner.email?.toLowerCase() ?? null,
        subject_id: owner.subject_id ?? null,
        user_agent: owner.user_agent?.slice(0, 500) ?? null,
      })
      .execute();
    return id;
  }

  /**
   * Read a cart, as the pages show it.
   *
   * @param id The cart.
   * @returns The cart, at the prices of the moment.
   * @throws {StoreError} If there is none, or if it became an order.
   */
  async view(id: string): Promise<Cart> {
    const { cart, lines } = await this.open(this.deps.db, id);
    return this.#describe(cart, await this.price(cart, lines));
  }

  /**
   * Read what a cart holds.
   *
   * @param db The database, or the transaction that changes it.
   * @param id The cart.
   * @returns The cart and its lines, in the order they were added.
   */
  async open(db: Db, id: string): Promise<{ cart: CartRecord; lines: CartLineRecord[] }> {
    const query = db.selectFrom("cart").selectAll().where("id", "=", id);
    const cart = await (db.isTransaction ? query.forUpdate() : query).executeTakeFirst();
    if (!cart) throw notFound("Unknown cart");
    if (cart.order_id) throw conflict("This cart is already an order");
    // Not in one statement: the lines are read once nobody else can change them.
    return { cart, lines: await this.#lines(db, id) };
  }

  /**
   * Compute what a cart costs.
   *
   * @param cart The cart.
   * @param lines Its lines.
   * @param db The transaction, if there is one.
   * @returns The amounts.
   */
  price(
    cart: CartRecord,
    lines: readonly CartLineRecord[],
    db?: Db,
    now?: Date,
  ): Promise<PricedCart> {
    return this.deps.pricing.price(
      {
        ...cart,
        lines,
        country_code: cart.shipping_address?.country_code ?? null,
        shipping_method: cart.shipping_method_id,
      },
      db,
      now,
    );
  }

  /**
   * Add a product to a cart.
   *
   * @param id The cart.
   * @param item What, how many, and every how many days for a subscription.
   * @returns The cart.
   * @throws {StoreError} If it is not sold, or not in stock.
   */
  async add(
    id: string,
    item: { variant_id: string; quantity: number; interval_days?: number | null },
  ): Promise<Cart> {
    const interval_days = item.interval_days ?? null;
    return this.#change(id, async (db, { cart, lines }) => {
      if (interval_days) await this.#assertSubscription(db, item.variant_id, interval_days);
      const same = lines.find(
        (line) => line.variant_id === item.variant_id && line.interval_days === interval_days,
      );
      if (!same && lines.length >= MAX_LINES) throw notAllowed("The cart is full");
      const quantity = (same?.quantity ?? 0) + item.quantity;
      await this.#assertStock(db, lines, { ...item, quantity, id: same?.id });
      if (same) {
        await db.updateTable("cart_line").set({ quantity }).where("id", "=", same.id).execute();
      } else {
        const row = { id: newId("item"), cart_id: cart.id, variant_id: item.variant_id };
        await db
          .insertInto("cart_line")
          .values({ ...row, quantity, interval_days })
          .execute();
      }
    });
  }

  /**
   * Change how many of a line are bought.
   *
   * @param id The cart.
   * @param lineId The line.
   * @param quantity How many; 0 takes the line out.
   * @returns The cart.
   */
  async setQuantity(id: string, lineId: string, quantity: number): Promise<Cart> {
    return this.#change(id, async (db, { lines }) => {
      const line = lines.find((one) => one.id === lineId);
      if (!line) {
        if (quantity === 0) return;
        throw notFound("This item is not in the cart any more");
      }
      if (quantity === 0) {
        await db.deleteFrom("cart_line").where("id", "=", lineId).execute();
        return;
      }
      if (quantity > line.quantity) await this.#assertStock(db, lines, { ...line, quantity });
      await db.updateTable("cart_line").set({ quantity }).where("id", "=", lineId).execute();
    });
  }

  /**
   * Use a code, or take it out.
   *
   * @param id The cart.
   * @param text What the customer typed; empty to take the code out.
   * @returns The cart, and why the code is refused. The former one then stays.
   */
  async applyCode(id: string, text: string): Promise<{ cart: Cart; reason: CodeRefusal | null }> {
    const { promotions } = this.deps.config;
    let reason: CodeRefusal | null = null;
    const cart = await this.#change(id, async (db, { cart: known, lines }) => {
      const change = (promotion_code_id: string | null) =>
        db.updateTable("cart").set({ promotion_code_id }).where("id", "=", id).execute();
      const typed = text.trim().toUpperCase();
      if (!typed) {
        await change(null);
        return;
      }
      const code = await db
        .selectFrom("promotion_code")
        .select("id")
        .where("code", "=", typed)
        .executeTakeFirst();
      if (!code) {
        reason = "UNKNOWN";
        return;
      }
      const isSecond = known.promotion_code_id && known.promotion_code_id !== code.id;
      const priced = await this.price({ ...known, promotion_code_id: code.id }, lines, db);
      reason = priced.code_refusal;
      if (!reason && isSecond && promotions.secondCode === "refuse") {
        const now = await this.price(known, lines, db);
        // A code that does not apply any more is not in the way.
        if (now.code) reason = "ONE_CODE_PER_ORDER";
      }
      if (!reason) await change(code.id);
    });
    return { cart, reason };
  }

  /**
   * Keep what the customer writes at the checkout.
   *
   * @param id The cart.
   * @param details The email and the addresses.
   * @param owner Who is signed in, if somebody is.
   * @returns The cart. Its shipping has to be chosen again when the country changes.
   */
  async setDetails(id: string, details: CartDetails, owner: CartOwner = {}): Promise<Cart> {
    return this.#change(id, async (db, { cart }) => {
      const { shipping_address: shipping, billing_address: billing, email } = details;
      const region = this.#regionOf(cart);
      if (shipping && !region.countries.includes(shipping.country_code)) {
        throw invalid("The store does not deliver to this country at these prices");
      }
      const hasMoved =
        shipping && shipping.country_code !== (cart.shipping_address?.country_code ?? null);
      await db
        .updateTable("cart")
        .set({
          ...(email && { email: email.toLowerCase() }),
          ...(shipping && { shipping_address: json(shipping) }),
          ...(billing !== undefined && { billing_address: billing && json(billing) }),
          ...(hasMoved && { shipping_method_id: null }),
          ...(owner.customer_id && { customer_id: owner.customer_id }),
          ...(owner.subject_id && { subject_id: owner.subject_id }),
          ...(owner.user_agent !== undefined && {
            user_agent: owner.user_agent?.slice(0, 500) ?? null,
          }),
        })
        .where("id", "=", id)
        .execute();
    });
  }

  /**
   * Follow a visitor who reads the store in another language, and maybe in another region.
   *
   * @param id The cart.
   * @param locale The language of the page.
   * @returns The cart, in the currency of the region.
   */
  async move(id: string, locale: string): Promise<Cart> {
    const region = regionOf(this.deps.config, locale);
    return this.#change(id, async (db, { cart }) => {
      const hasMoved = region.id !== cart.region_id;
      await db
        .updateTable("cart")
        .set({
          ...{ locale, region_id: region.id, currency_code: region.currency },
          ...(hasMoved && { shipping_method_id: null }),
          ...(hasMoved &&
            !region.countries.includes(cart.shipping_address?.country_code ?? "") && {
              shipping_address: null,
            }),
        })
        .where("id", "=", id)
        .execute();
    });
  }

  /** @param id The cart. @returns The ways to ship it, the cheapest first. */
  async shippingOptions(id: string): Promise<ShippingOption[]> {
    const { cart, lines } = await this.open(this.deps.db, id);
    const { quotes } = await this.price(cart, lines);
    return quotes.map((quote) => ({ id: quote.methodId, ...methodOf(quote) }));
  }

  /**
   * Choose how a cart is shipped.
   *
   * @param id The cart.
   * @param methodId One of {@link shippingOptions}.
   * @returns The cart.
   */
  async chooseShipping(id: string, methodId: string): Promise<Cart> {
    const { db } = this.deps;
    const { cart, lines } = await this.open(db, id);
    const priced = await this.price({ ...cart, shipping_method_id: methodId }, lines);
    if (priced.shipping?.quote.methodId !== methodId) {
      throw notAllowed("This way to ship is not offered for this cart");
    }
    await db
      .updateTable("cart")
      .set({ shipping_method_id: methodId, updated_at: new Date() })
      .where("id", "=", id)
      .where("order_id", "is", null)
      .execute();
    return this.#describe(cart, priced);
  }

  /**
   * Remember who brought the visitor.
   *
   * @param id The cart.
   * @param affiliateId The affiliate whose link they followed.
   */
  async attribute(id: string, affiliateId: string): Promise<void> {
    await this.deps.db
      .updateTable("cart")
      .set({ affiliate_id: affiliateId, affiliate_source: "LINK" })
      .where("id", "=", id)
      .where("order_id", "is", null)
      .execute();
  }

  /** @param db The transaction that places an order. @param id The cart. @param orderId What it became. */
  async close(db: Db, id: string, orderId: string): Promise<void> {
    await db
      .updateTable("cart")
      .set({ order_id: orderId, updated_at: new Date() })
      .where("id", "=", id)
      .execute();
  }

  /**
   * Keep the agreement of a customer to be charged again and again.
   *
   * @param id The cart.
   * @param mandate What they read, and its version.
   */
  async agree(id: string, mandate: { text: string; version: string }): Promise<void> {
    await this.#change(id, async (db) => {
      await db
        .updateTable("cart")
        .set({
          mandate_text: mandate.text,
          mandate_version: mandate.version,
          mandate_at: new Date(),
        })
        .where("id", "=", id)
        .execute();
    });
  }

  /** @param db The database. @param id The cart. @returns Its lines, in the order they were added. */
  async #lines(db: Db, id: string): Promise<CartLineRecord[]> {
    return db
      .selectFrom("cart_line")
      .selectAll()
      .where("cart_id", "=", id)
      .orderBy("created_at")
      .orderBy("id")
      .execute();
  }

  /** @param id The cart. @param work What changes it, while nobody else can. @returns The cart, after it. */
  async #change(
    id: string,
    work: (db: Db, content: { cart: CartRecord; lines: CartLineRecord[] }) => Promise<void>,
  ): Promise<Cart> {
    const { cart, lines } = await this.deps.changes.run(async (db) => {
      await work(db, await this.open(db, id));
      const cart = await db
        .updateTable("cart")
        .set({ updated_at: new Date() })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      return { cart, lines: await this.#lines(db, id) };
    });
    // Outside of the transaction: the price is only read.
    return this.#describe(cart, await this.price(cart, lines));
  }

  /** @param db The transaction. @param lines The lines of the cart. @param wanted The one that changes. */
  async #assertStock(
    db: Db,
    lines: readonly CartLineRecord[],
    wanted: { id?: string; variant_id: string; quantity: number },
  ): Promise<void> {
    if (wanted.quantity > MAX_QUANTITY) throw invalid("The quantity is too large");
    const sold = await db
      .selectFrom("variant")
      .innerJoin("product", "product.id", "variant.product_id")
      .select("variant.id")
      .where("variant.id", "=", wanted.variant_id)
      .where("variant.deleted_at", "is", null)
      .where("product.deleted_at", "is", null)
      .where("product.status", "=", "PUBLISHED")
      .executeTakeFirst();
    if (!sold) throw notFound("This product is not sold any more");
    const units = (await readStock(db, [wanted.variant_id])).get(wanted.variant_id) ?? 0;
    // The same variant may be on another line, as a subscription.
    const others = lines
      .filter((line) => line.variant_id === wanted.variant_id && line.id !== wanted.id)
      .reduce((all, line) => all + line.quantity, 0);
    if (others + wanted.quantity > units) throw notAllowed("There is not enough stock left");
  }

  /** @param db The transaction. @param variantId A variant. @param days The interval that is asked. */
  async #assertSubscription(db: Db, variantId: string, days: number): Promise<void> {
    if (!this.deps.config.flags.subscriptions) throw notAllowed("This store has no subscriptions");
    const product = await db
      .selectFrom("variant")
      .innerJoin("product", "product.id", "variant.product_id")
      .select("product.subscription_intervals")
      .where("variant.id", "=", variantId)
      .executeTakeFirst();
    const offered = product?.subscription_intervals ?? [];
    if (offered.length === 0) throw notAllowed("This product has no subscription");
    if (!offered.includes(days)) throw notAllowed("This interval is not offered");
  }

  /** @param cart A cart. @returns Its region. */
  #regionOf({ region_id }: CartRecord) {
    const region = this.deps.config.regions.find(({ id }) => id === region_id);
    if (!region) throw notFound("The store does not sell in this region any more");
    return region;
  }

  /** @param cart A cart. @param priced What it costs. @returns It, as the pages show it. */
  #describe(cart: CartRecord, priced: PricedCart): Cart {
    const { currency_code: currency, region } = priced;
    const threshold = this.deps.config.shipping.freeOver[currency];
    const address = cart.shipping_address;
    return {
      id: cart.id,
      locale: cart.locale,
      currency,
      countries: region.countries,
      email: cart.email,
      address: address && {
        first_name: address.first_name,
        last_name: address.last_name,
        address_1: address.address_1,
        address_2: address.address_2 ?? "",
        postal_code: address.postal_code,
        city: address.city,
        country_code: address.country_code,
        phone: address.phone ?? "",
      },
      items: priced.lines.map((line) => ({
        id: line.id,
        variant_id: line.variant_id,
        product_id: line.product_id,
        product_path: line.path,
        title: line.title,
        variant_title: line.variant_title,
        image: line.image_url,
        quantity: line.quantity,
        unit_price: line.unit_price,
        total: line.total,
        interval_days: line.interval_days,
      })),
      code: priced.code?.code ?? null,
      code_refusal: priced.code_refusal,
      item_total: priced.item_total,
      discount_total: priced.discount_total,
      shipping_total: priced.shipping_total,
      tax_total: priced.tax_total,
      total: priced.total,
      shipping_option_id: priced.shipping?.quote.methodId ?? null,
      free_shipping_missing:
        threshold === undefined
          ? null
          : Math.max(0, roundMoney(threshold - priced.item_total, currency)),
    };
  }

  /**
   * Delete the open carts of someone, and what the others say of them: their orders know it.
   *
   * @param db The transaction that erases them.
   * @param person Who.
   */
  async forget(db: Db, person: { email: string; customerIds: readonly string[] }): Promise<void> {
    const isTheirs = sql<boolean>`(cart.email = ${person.email}
      or cart.customer_id = ${anyOf(person.customerIds)})`;
    await db.deleteFrom("cart").where("order_id", "is", null).where(isTheirs).execute();
    const nothing = { subject_id: null, user_agent: null, email: null };
    await db
      .updateTable("cart")
      .set({ ...nothing, shipping_address: null, billing_address: null })
      .where(isTheirs)
      .execute();
  }

  /** @param before Delete the carts that never became an order, and did not change since then. */
  async purge(before: Date): Promise<void> {
    await this.deps.db
      .deleteFrom("cart")
      .where("order_id", "is", null)
      .where("updated_at", "<", before)
      .execute();
  }

  /** @param id A cart. @returns Whether it can still become an order. */
  async isOpen(id: string): Promise<boolean> {
    const cart = await this.deps.db
      .selectFrom("cart")
      .select("id")
      .where("id", "=", id)
      .where("order_id", "is", null)
      .executeTakeFirst();
    return cart !== undefined;
  }
}

/** @param quote A way to ship. @returns It, as the pages show it. */
export function methodOf(quote: Omit<ShippingQuote, "methodId">): DeliveryMethod {
  return {
    code: quote.methodCode,
    name: quote.name,
    price: quote.price,
    currency_code: quote.currencyCode,
    from: quote.estimate.from,
    to: quote.estimate.to,
  };
}

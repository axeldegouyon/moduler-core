import { marketOf, type StoreConfig, translationFor } from "@moduler/contracts";
import type {
  Category,
  CategoryDetails,
  CategoryLink,
  Product,
  ProductSummary,
  Variant,
} from "@moduler/contracts/shop";
import { sql } from "kysely";
import type { Addresses, LocalPath } from "../addresses/index.js";
import type { Cache } from "../platform/cache.js";
import type { Hooks, Kinds } from "../kernel/index.js";
import { hashToken } from "../platform/crypto.js";
import { anyOf, type Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import {
  type Prices,
  readPrices,
  shownPrice,
  unitPrice,
  type VariantPrice,
} from "../prices/index.js";
import { firstPictures, readChoices, readOptions } from "./products.js";
import { readSafety } from "./safety.js";
import { CATEGORIES, LISTS, productsIn, productTag } from "../tags/index.js";
import { readCategoryTexts, readProductTexts, seoOf, textOf } from "./texts.js";

/** Above it, every page is drawn again: finding which ones would take longer. */
const MAX_CHANGED = 50;
/** How many products the storefront draws before a visitor asks for them. */
const MAX_BEST_SELLERS = 50;

/** Which products a list shows. */
export interface ProductQuery {
  /** The products of a category. */
  category?: string;
  ids?: readonly string[];
  limit: number;
  offset: number;
}

/** What the storefront draws again. */
export interface ChangedPages {
  products: { id: string; handle: string; paths: LocalPath[] }[];
  categories: { id: string; paths: LocalPath[] }[];
}

interface Dependencies {
  db: Db;
  cache: Cache;
  addresses: Addresses;
  prices: Prices;
  hooks: Pick<Hooks, "call" | "version">;
  kinds: Pick<Kinds, "available">;
  config: Pick<StoreConfig, "locales" | "defaultLocale" | "defaultRegion" | "regions" | "prices">;
}

/** The catalog, as the visitors see it. */
export class ShopCatalog {
  #version: string | null = null;

  /** @param deps The database, the cache and the languages. */
  constructor(private readonly deps: Dependencies) {}

  /** What tells the answers of these settings from those of others: they show a price. */
  get version(): string {
    const { config, hooks } = this.deps;
    const parts = [hooks.version, config.regions, config.defaultRegion, config.prices];
    return (this.#version ??= hashToken(JSON.stringify(parts)).slice(0, 12));
  }

  /**
   * List published products, the last one first.
   *
   * @param locale The language of the page, which gives the currency too.
   * @param query Which ones.
   * @returns The products, and how many there are.
   */
  list(
    locale: string,
    query: ProductQuery,
  ): Promise<{ products: ProductSummary[]; count: number }> {
    // Only the products of a fixed list are known before the answer. Any other list is read again
    // after each changed product, which may have entered it or left it.
    const tags = query.ids ? query.ids.map(productTag) : [LISTS, CATEGORIES];
    const { db, cache } = this.deps;
    return cache.read(tags, `list|${locale}|${this.version}|${JSON.stringify(query)}`, async () => {
      const rows = db
        .selectFrom("product")
        .where("status", "=", "PUBLISHED")
        .where("deleted_at", "is", null)
        .$if(Boolean(query.ids), (all) => all.where("id", "=", anyOf(query.ids!)))
        .$if(Boolean(query.category), (all) =>
          all.where("id", "in", (row) =>
            row
              .selectFrom("product_category")
              .select("product_id")
              .where("category_id", "=", query.category!),
          ),
        );
      const { limit: _limit, offset: _offset, ...which } = query;
      const [page, count] = await Promise.all([
        rows
          .select(["id", "handle"])
          .orderBy("created_at", "desc")
          .orderBy("id")
          .limit(query.limit)
          .offset(query.offset)
          .execute(),
        // The slowest part of a large category, and the same for each of its pages.
        cache.read(tags, `count|${JSON.stringify(which)}`, async () => {
          const all = rows.select(sql<number>`count(*)`.as("count"));
          return (await all.executeTakeFirstOrThrow()).count;
        }),
      ]);
      return { products: await this.#summarize(page, locale), count };
    });
  }

  /**
   * Read a published product.
   *
   * @param id Its id, or its name in the files.
   * @param locale The language of the page.
   * @returns Everything its page shows; null when nobody may see it.
   */
  async product(id: { id: string } | { handle: string }, locale: string): Promise<Product | null> {
    if ("id" in id) {
      const tags = [productTag(id.id), CATEGORIES];
      return this.deps.cache.read(tags, `product|${locale}|${this.version}`, () =>
        this.#read(id.id, locale),
      );
    }
    const row = await this.deps.db
      .selectFrom("product")
      .select("id")
      .where("handle", "=", id.handle)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    return row ? this.product(row, locale) : null;
  }

  /**
   * Say which variants of a product are in stock at this moment. It is never kept: the page is.
   *
   * @param id The product.
   * @returns Whether each variant can be bought.
   * @throws {StoreError} If nobody may see the product.
   */
  async stock(id: string): Promise<Record<string, boolean>> {
    const rows = await this.deps.db
      .selectFrom("variant")
      .innerJoin("product", "product.id", "variant.product_id")
      .select("variant.id")
      .where("product.id", "=", id)
      .where("product.status", "=", "PUBLISHED")
      .where("variant.deleted_at", "is", null)
      .execute();
    if (rows.length === 0) throw notFound("Unknown product");
    const units = await this.deps.kinds.available(
      this.deps.db,
      rows.map((row) => row.id),
    );
    return Object.fromEntries(
      rows.map(({ id: variant }) => [variant, (units.get(variant) ?? 0) > 0]),
    );
  }

  /** @returns The addresses of the products that sell the most, then of the last ones. */
  async bestSellers(): Promise<{ id: string; paths: Record<string, string> }[]> {
    const rows = await this.deps.db
      .selectFrom("product")
      .select(["id", "handle"])
      .where("status", "=", "PUBLISHED")
      .where("deleted_at", "is", null)
      .orderBy("sold_recently", "desc")
      .orderBy("id")
      .limit(MAX_BEST_SELLERS)
      .execute();
    const paths = await this.deps.addresses.pathsOf("PRODUCT", rows);
    return rows.map(({ id }) => ({ id, paths: paths[id]! }));
  }

  /**
   * List the addresses of the products, for the search engines.
   *
   * @param after The id of the last product of the page before.
   * @param limit How many.
   * @returns The addresses, and the id to ask the next ones with.
   */
  async listAddresses(after: string, limit: number) {
    const rows = await this.deps.db
      .selectFrom("product")
      .select(["id", "handle", "updated_at"])
      .where("status", "=", "PUBLISHED")
      .where("deleted_at", "is", null)
      .where("id", ">", after)
      .orderBy("id")
      .limit(limit)
      .execute();
    const paths = await this.deps.addresses.pathsOf("PRODUCT", rows);
    return {
      products: rows.map(({ id, updated_at }) => ({ id, paths: paths[id]!, updated_at })),
      next: rows.length === limit ? rows.at(-1)!.id : null,
    };
  }

  /**
   * List the published categories, in the order of the shop.
   *
   * @param locale The language of the page.
   * @returns The categories, with the words of the search engines.
   */
  categories(locale: string): Promise<CategoryDetails[]> {
    return this.deps.cache.read([CATEGORIES], `categories|${locale}`, async () => {
      const { db, addresses, config } = this.deps;
      const [rows, texts] = await Promise.all([
        db
          .selectFrom("category")
          .select(["id", "handle", "parent_id"])
          .where("is_published", "=", true)
          .where("deleted_at", "is", null)
          .orderBy("position")
          .orderBy("handle")
          .execute(),
        readCategoryTexts(db),
      ]);
      const all = rows.map(({ id, handle, parent_id }) => {
        const own = texts.get(id) ?? {};
        const paths = addresses.inEachLanguage(
          Object.entries(own).map(([language, { path }]) => ({ locale: language, path })),
          handle,
        );
        const link: CategoryLink = {
          id,
          handle,
          name: textOf(own, "name", locale, config.defaultLocale) ?? handle,
          path: paths[locale] ?? handle,
        };
        const description = textOf(own, "description", locale, config.defaultLocale) ?? "";
        return { parent_id, link, paths, description, seo: seoOf(own, locale) };
      });
      const byId = new Map(all.map((one) => [one.link.id, one.link]));
      return all.map(({ link, parent_id, ...category }) => ({
        ...link,
        paths: category.paths,
        description: category.description,
        parent: byId.get(parent_id ?? "") ?? null,
        children: all.flatMap((one) => (one.parent_id === link.id ? [one.link] : [])),
        seo: category.seo,
      }));
    });
  }

  /**
   * Find the pages that a change makes wrong.
   *
   * @param tags What changed.
   * @returns The products and their categories, deleted ones included; null when it is simpler to
   *   draw every page again.
   */
  async changed(tags: readonly string[]): Promise<ChangedPages | null> {
    const ids = [...new Set(productsIn(tags))];
    if (tags.includes(CATEGORIES) || ids.length === 0 || ids.length > MAX_CHANGED) return null;
    const { db, addresses } = this.deps;
    const [products, categories] = await Promise.all([
      db.selectFrom("product").select(["id", "handle"]).where("id", "=", anyOf(ids)).execute(),
      db
        .selectFrom("product_category as linked")
        .innerJoin("category", "category.id", "linked.category_id")
        .select(["category.id", "category.handle"])
        .distinct()
        .where("linked.product_id", "=", anyOf(ids))
        .execute(),
    ]);
    const [productPaths, categoryPaths] = await Promise.all([
      addresses.everyPathOf("PRODUCT", products),
      addresses.everyPathOf("CATEGORY", categories),
    ]);
    return {
      products: products.map(({ id, handle }) => ({ id, handle, paths: productPaths[id]! })),
      categories: categories.map(({ id }) => ({ id, paths: categoryPaths[id]! })),
    };
  }

  /** @param rows Products of a list. @param locale The language. @returns What the list shows. */
  async #summarize(
    rows: readonly { id: string; handle: string }[],
    locale: string,
  ): Promise<ProductSummary[]> {
    const { db, config, addresses } = this.deps;
    const ids = rows.map(({ id }) => id);
    if (ids.length === 0) return [];
    const market = marketOf(config, locale);
    const [texts, images, variants] = await Promise.all([
      readProductTexts(db, ids),
      firstPictures(db, ids),
      db
        .selectFrom("variant")
        .select(["id", "product_id"])
        .where("product_id", "=", anyOf(ids))
        .where("deleted_at", "is", null)
        .execute(),
    ]);
    const variantIds = variants.map(({ id }) => id);
    const [prices, stock] = await Promise.all([
      readPrices(db, config, variantIds, market),
      this.deps.kinds.available(db, variantIds),
    ]);
    return rows.map(({ id, handle }) => {
      const own = variants.filter(({ product_id }) => product_id === id);
      const words = texts.get(id) ?? {};
      const paths = addresses.inEachLanguage(
        Object.entries(words).map(([language, { path }]) => ({ locale: language, path })),
        handle,
      );
      return {
        id,
        handle,
        path: paths[locale] ?? handle,
        title: textOf(words, "title", locale, config.defaultLocale) ?? handle,
        subtitle: textOf(words, "subtitle", locale, config.defaultLocale) ?? "",
        image: images.get(id) ?? null,
        ...cheapest(
          own.flatMap((variant) => prices.get(variant.id) ?? []),
          market.currency,
        ),
        inStock: own.some((variant) => (stock.get(variant.id) ?? 0) > 0),
      };
    });
  }

  /** @param id A product. @param locale The language. @returns Everything its page shows. */
  async #read(id: string, locale: string): Promise<Product | null> {
    const { db, config, hooks } = this.deps;
    const row = await db
      .selectFrom("product")
      .select(["id", "handle"])
      .where("id", "=", id)
      .where("status", "=", "PUBLISHED")
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    if (!row) return null;
    const [
      [summary],
      texts,
      images,
      categories,
      tree,
      options,
      variants,
      safety,
      claims,
      additions,
    ] = await Promise.all([
      this.#summarize([row], locale),
      readProductTexts(db, [id]),
      db
        .selectFrom("product_media")
        .innerJoin("media_file", "media_file.id", "product_media.media_id")
        .select("media_file.url")
        .where("product_id", "=", id)
        .orderBy("position")
        .execute(),
      db
        .selectFrom("product_category")
        .select("category_id")
        .where("product_id", "=", id)
        .execute(),
      this.categories(locale),
      readOptions(db, [id]),
      this.#variants(id, locale),
      readSafety(db, id),
      db
        .selectFrom("approved_claim")
        .select("claim_text")
        .where("product_id", "=", id)
        .where("locale", "=", locale)
        .where("approved_at", "is not", null)
        .orderBy("created_at")
        .execute(),
      hooks.call("products.shown", db, { ids: [id], locale }),
    ]);
    const added = additions.map(({ answer }) => answer.get(id) ?? {});
    const words = texts.get(id) ?? {};
    const own = new Set(categories.map(({ category_id }) => category_id));
    const { addresses } = this.deps;
    return {
      ...summary!,
      // The same price, with what the law asks to say of a sale.
      price:
        variants
          .flatMap(({ price }) => price ?? [])
          .find(({ amount }) => amount === summary!.price?.amount) ?? null,
      paths: addresses.inEachLanguage(
        Object.entries(words).map(([language, { path }]) => ({ locale: language, path })),
        row.handle,
      ),
      description: textOf(words, "description", locale, config.defaultLocale) ?? "",
      images: images.map(({ url }) => url),
      categories: tree.filter((category) => own.has(category.id)).map(linkOf),
      options: (options.get(id) ?? []).map((option) => {
        const title = translationFor(option.translations, locale) ?? option.title;
        return {
          title,
          values: option.values
            .map(({ value, translations }) => translationFor(translations, locale) ?? value)
            .filter((value) => variants.some((variant) => variant.options[title] === value)),
        };
      }),
      variants,
      attributes: {
        ...words[config.defaultLocale]?.attributes,
        ...translationFor(words, locale)?.attributes,
        ...words[locale]?.attributes,
      },
      safety: safety && {
        manufacturer_name: safety.manufacturer_name,
        manufacturer_address: safety.manufacturer_address,
        responsible_person_name: safety.responsible_person_name,
        responsible_person_address: safety.responsible_person_address,
        identifier: safety.identifier,
        warnings:
          translationFor(safety.warnings, locale) ?? safety.warnings[config.defaultLocale] ?? null,
      },
      claims: claims.map(({ claim_text }) => claim_text),
      rating: added.find(({ rating }) => rating)?.rating ?? null,
      extras: Object.fromEntries(
        additions.flatMap(({ module }, index) =>
          added[index]?.extra ? [[module, added[index].extra]] : [],
        ),
      ),
      seo: seoOf(words, locale),
    };
  }

  /** @param id A product. @param locale The language. @returns What it sells. */
  async #variants(id: string, locale: string): Promise<Variant[]> {
    const { db, config, kinds, prices: allPrices } = this.deps;
    const market = marketOf(config, locale);
    const rows = await db
      .selectFrom("variant")
      .select(["id", "sku", "title", "translations"])
      .where("product_id", "=", id)
      .where("deleted_at", "is", null)
      .orderBy("position")
      .execute();
    const ids = rows.map((row) => row.id);
    const [prices, stock, choices, parts] = await Promise.all([
      readPrices(db, config, ids, market),
      kinds.available(db, ids),
      readChoices(db, ids),
      db
        .selectFrom("variant_component as held")
        .innerJoin("variant as part", "part.id", "held.component_id")
        .select(["held.variant_id", "held.quantity", "part.product_id"])
        .where("held.variant_id", "=", anyOf(ids))
        .orderBy("part.sku")
        .execute(),
    ]);
    const onSale = [...prices].flatMap(([variant, price]) =>
      unitPrice(price, 1) < price.base ? [variant] : [],
    );
    const [lowest, titles] = await Promise.all([
      allPrices.lowestPrior(onSale, market),
      readProductTexts(
        db,
        parts.map(({ product_id }) => product_id),
      ),
    ]);
    return rows.map(({ id: variant, sku, title, translations }) => {
      const price = prices.get(variant);
      return {
        id: variant,
        sku,
        title: translationFor(translations, locale) ?? title,
        options: Object.fromEntries(
          (choices.get(variant) ?? []).map(({ option, value }) => [
            translationFor(option.translations, locale) ?? option.title,
            translationFor(value.translations, locale) ?? value.value,
          ]),
        ),
        price: price ? shownPrice(price, market.currency, lowest.get(variant)) : null,
        inStock: (stock.get(variant) ?? 0) > 0,
        tiers: price?.tiers ?? [],
        components: parts
          .filter((part) => part.variant_id === variant)
          .map(({ product_id, quantity }) => ({
            product_id,
            title:
              textOf(titles.get(product_id) ?? {}, "title", locale, config.defaultLocale) ?? "",
            quantity,
          })),
      };
    });
  }
}

/** @param category A category. @returns What a link to it needs. */
export const linkOf = ({ id, handle, name, path }: Category): CategoryLink => ({
  id,
  handle,
  name,
  path,
});

/** @param prices The prices of the variants of a product. @param currency Their currency. @returns The lowest one. */
function cheapest(
  prices: readonly VariantPrice[],
  currency: string,
): Pick<ProductSummary, "price" | "hasSeveralPrices"> {
  const [first, ...others] = prices
    .map((price) => shownPrice(price, currency))
    .sort((a, b) => a.amount - b.amount);
  return {
    price: first ?? null,
    hasSeveralPrices: others.some(({ amount }) => amount !== first!.amount),
  };
}

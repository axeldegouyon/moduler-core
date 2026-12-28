import { isPath, subscriptionIntervalsOf, translationFor } from "@moduler/config";
import { type Backend, BackendError } from "./backend.js";
import { CATALOG_TAG, categoryTag, LISTS_TAG, productTag } from "./cache-tags.js";
import type { LiveConfig } from "./live-config.js";
import { regionOf } from "./public-config.js";
import type {
  Category,
  CategoryDetails,
  CategoryLink,
  ProductPrice,
  Product,
  ProductSummary,
  ReviewPage,
  ProductSafety,
  Seo,
  Variant,
} from "./types.js";

const LIST_FIELDS =
  "id,handle,title,subtitle,description,thumbnail,metadata,created_at,*images,*categories,*options,*options.values,*variants,*variants.options,*variants.options.option,*variants.calculated_price,+variants.inventory_quantity";
const CATEGORY_FIELDS =
  "id,handle,name,description,rank,parent_category.id,parent_category.handle,parent_category.name,category_children.id,category_children.handle,category_children.name";
const STOCK_FIELDS =
  "id,variants.id,variants.manage_inventory,variants.allow_backorder,+variants.inventory_quantity";
const PAGE = 100;

interface RawStock {
  id: string;
  manage_inventory: boolean;
  allow_backorder: boolean;
  inventory_quantity?: number;
}

interface RawVariant extends RawStock {
  sku: string | null;
  title: string;
  options: { value: string; option: { title: string } | null }[] | null;
  calculated_price?: {
    calculated_amount: number;
    original_amount: number;
    currency_code: string;
  } | null;
}

interface RawProduct {
  id: string;
  handle: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  thumbnail: string | null;
  metadata:
    | (Record<string, unknown> & {
        attributes?: Record<string, unknown>;
        attribute_translations?: Record<string, Record<string, unknown>>;
      })
    | null;
  images: { url: string }[] | null;
  categories: RawLink[] | null;
  options: { title: string }[] | null;
  variants: RawVariant[] | null;
}

type RawLink = Pick<CategoryLink, "id" | "handle" | "name">;

interface RawCategory extends RawLink {
  description: string | null;
  parent_category: RawLink | null;
  category_children: RawLink[] | null;
}

/** The last part of the address of something in each language. */
type Paths = Readonly<Record<string, string>>;

/** What Medusa does not know of the categories, by id. */
type CategoryExtras = Readonly<Record<string, { paths: Paths; seo: Record<string, Seo> }>>;

interface ProductExtras {
  safety: ProductSafety | null;
  claims: string[];
  lowest_prior_prices: Record<string, number>;
  offers: Record<string, Pick<Variant, "tiers" | "components">>;
  rating: { count: number; average: number | null };
  seo: Seo | null;
  paths: Paths;
}

/** What an address leads to. */
export interface Located {
  id: string;
  /** The language in which the address is, or was, its own. */
  locale: string;
}

export interface ProductQuery {
  /** Only the products of a category. */
  categoryId?: string;
  /** Only these products. */
  ids?: string[];
  limit?: number;
  offset?: number;
}

/** Reads the catalog for the pages of a store; answers are cached until the catalog changes. */
export class Catalog {
  /** @param backend The backend. @param config The config of the store. */
  constructor(
    private readonly backend: Backend,
    private readonly config: Pick<LiveConfig, "read">,
  ) {}

  /**
   * Find Medusa's region of a locale.
   *
   * @param locale The locale of the page.
   * @returns The region's id.
   * @throws {Error} If the store was not seeded with its config.
   */
  async regionId(locale: string): Promise<string> {
    const config = await this.config.read();
    const [country] = regionOf(config, locale).countries;
    const { regions } = await this.backend.call<{
      regions: { id: string; countries: { iso_2: string }[] }[];
    }>("/store/regions", { query: { limit: PAGE }, cacheTags: [CATALOG_TAG] });
    const region = regions.find(({ countries }) =>
      countries.some(({ iso_2 }) => iso_2 === country),
    );
    if (!region) throw new Error(`No region delivers to ${country}: seed the store first`);
    return region.id;
  }

  /**
   * List products.
   *
   * @param locale The locale of the page.
   * @param query Which ones; the most recent first.
   * @returns A page of products and how many there are.
   */
  async listProducts(
    locale: string,
    query: ProductQuery = {},
  ): Promise<{ products: ProductSummary[]; count: number }> {
    if (query.ids?.length === 0) return { products: [], count: 0 };
    // Only the products of a fixed list are known before the answer. Any other list refreshes with
    // each changed product, which may have entered it or left it.
    return this.list(locale, query, query.ids?.map(productTag) ?? [LISTS_TAG]);
  }

  /**
   * Find what an address leads to, even an old one or one in another language.
   *
   * @param kind The part of the store.
   * @param path The last part of the address.
   * @param locale The language of the address.
   * @returns What it leads to, or null.
   */
  async locate(
    kind: "products" | "categories",
    path: string,
    locale: string,
  ): Promise<Located | null> {
    if (!isPath(path)) return null;
    const { found } = await this.backend.call<{ found: Located | null }>(
      `/store/moduler/addresses/${kind}/${path}`,
      {
        query: { locale },
        cacheTags: [CATALOG_TAG, ...(kind === "products" ? [productTag(path)] : [])],
      },
    );
    return found;
  }

  /**
   * Read one product with everything its page shows.
   *
   * @param id The product.
   * @param locale The locale of the page.
   * @returns The product, or null when it is not for sale.
   */
  async getProduct(id: string, locale: string): Promise<Product | null> {
    const [{ products }, extras] = await Promise.all([
      this.read(locale, { id, limit: 1 }, [productTag(id)]),
      this.readExtras(id, locale),
    ]);
    const [raw] = products;
    return raw && extras ? this.complete(raw, extras, locale) : null;
  }

  /**
   * Read the product that another one names in its attributes.
   *
   * @param handle Its handle.
   * @param locale The locale of the page.
   * @returns The product, or null when it is not for sale.
   */
  async getProductByHandle(handle: string, locale: string): Promise<Product | null> {
    const { products } = await this.read(locale, { handle, limit: 1 }, [productTag(handle)]);
    const [raw] = products;
    const extras = raw && (await this.readExtras(raw.id, locale));
    return extras ? this.complete(raw, extras, locale) : null;
  }

  /**
   * Tell where products are.
   *
   * @param ids Their ids.
   * @returns The last part of the address of each one that is for sale, in every language.
   */
  async listPaths(ids: readonly string[]): Promise<Readonly<Record<string, Paths>>> {
    if (ids.length === 0) return {};
    // In one order, so that the same products are asked once.
    const sorted = [...new Set(ids)].sort();
    const { paths } = await this.backend.call<{ paths: Record<string, Paths> }>(
      "/store/moduler/products/paths",
      {
        query: { ids: sorted.join(",") },
        cacheTags: [CATALOG_TAG, ...sorted.map(productTag)],
      },
    );
    return paths;
  }

  /** @returns What Moduler adds to a product, or null when it is not for sale. */
  private async readExtras(id: string, locale: string): Promise<ProductExtras | null> {
    try {
      return await this.backend.call<ProductExtras>(`/store/moduler/products/${id}`, {
        query: { locale, currency: regionOf(await this.config.read(), locale).currency },
        cacheTags: [CATALOG_TAG, productTag(id)],
      });
    } catch (error) {
      if (error instanceof BackendError && error.status === 404) return null;
      throw error;
    }
  }

  /** @returns The product as its page shows it. */
  private async complete(raw: RawProduct, extras: ProductExtras, locale: string): Promise<Product> {
    const { flags } = await this.config.read();
    const categories = await this.categoryExtras();
    const variants = (raw.variants ?? []).map((variant): Variant => {
      const price = priceOf(variant);
      return {
        id: variant.id,
        sku: variant.sku,
        title: variant.title,
        options: Object.fromEntries(
          (variant.options ?? []).flatMap(({ option, value }) =>
            option ? [[option.title, value]] : [],
          ),
        ),
        price: price && {
          ...price,
          lowestPrior: price.compareAt ? (extras.lowest_prior_prices[variant.id] ?? null) : null,
        },
        inStock: isInStock(variant),
        tiers: extras.offers[variant.id]?.tiers ?? [],
        components: extras.offers[variant.id]?.components ?? [],
      };
    });
    return {
      ...summarize(raw, extras.paths, locale),
      paths: extras.paths,
      description: raw.description ?? "",
      images: (raw.images ?? []).map((image) => image.url),
      categories: (raw.categories ?? []).map((category) => linkTo(category, categories, locale)),
      options: (raw.options ?? []).map(({ title }) => ({
        title,
        values: [...new Set(variants.flatMap((variant) => variant.options[title] ?? []))],
      })),
      variants,
      attributes: {
        ...raw.metadata?.attributes,
        ...translationFor(raw.metadata?.attribute_translations ?? {}, locale),
      },
      subscriptionIntervals: flags.subscriptions ? subscriptionIntervalsOf(raw.metadata) : [],
      safety: extras.safety,
      claims: extras.claims,
      rating: extras.rating,
      seo: extras.seo,
    };
  }

  /**
   * Read what can be bought right now, which the pages may show a few minutes late.
   *
   * @param productId The product.
   * @returns Whether each variant is in stock, by id. Never how many are left.
   * @throws {BackendError} If the product is not for sale, or the backend does not answer.
   */
  async readStock(productId: string): Promise<Record<string, boolean>> {
    const { product } = await this.backend.call<{ product: { variants: RawStock[] | null } }>(
      `/store/products/${encodeURIComponent(productId)}`,
      { query: { fields: STOCK_FIELDS } },
    );
    return Object.fromEntries(
      (product.variants ?? []).map((variant) => [variant.id, isInStock(variant)]),
    );
  }

  /**
   * List the products that visitors want most.
   *
   * @returns The last part of their address in each language, the best-selling first, then the most
   *   recent ones.
   */
  async listBestSellers(): Promise<Paths[]> {
    const { products } = await this.backend.call<{ products: { paths: Paths }[] }>(
      "/store/moduler/products/best-sellers",
    );
    return products.map(({ paths }) => paths);
  }

  /**
   * List where every product is, for the sitemap.
   *
   * @returns The last part of their addresses, with the date of their last change.
   */
  async listAddresses(): Promise<{ paths: Paths; updatedAt: string }[]> {
    const addresses: { paths: Paths; updatedAt: string }[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { products, count } = await this.backend.call<{
        products: { id: string; updated_at: string }[];
        count: number;
      }>("/store/products", {
        query: { fields: "id,updated_at", limit: PAGE, offset },
        cacheTags: [CATALOG_TAG, LISTS_TAG],
      });
      const paths = await this.listPaths(products.map(({ id }) => id));
      addresses.push(
        ...products.flatMap(({ id, updated_at }) =>
          paths[id] ? [{ paths: paths[id], updatedAt: updated_at }] : [],
        ),
      );
      if (offset + PAGE >= count) return addresses;
    }
  }

  /**
   * List the categories.
   *
   * @param locale The locale of the page.
   * @returns Every category with its parent and children.
   */
  async listCategories(locale: string): Promise<Category[]> {
    const categories: Category[] = [];
    const extras = await this.categoryExtras();
    for (let offset = 0; ; offset += PAGE) {
      const { product_categories, count } = await this.backend.call<{
        product_categories: RawCategory[];
        count: number;
      }>("/store/product-categories", {
        query: { limit: PAGE, offset, locale, fields: CATEGORY_FIELDS },
        cacheTags: [CATALOG_TAG],
      });
      categories.push(
        ...product_categories.map((category) => ({
          ...linkTo(category, extras, locale),
          paths: extras[category.id]?.paths ?? {},
          description: category.description ?? "",
          parent: category.parent_category && linkTo(category.parent_category, extras, locale),
          children: (category.category_children ?? []).map((child) =>
            linkTo(child, extras, locale),
          ),
        })),
      );
      if (offset + PAGE >= count) return categories;
    }
  }

  /**
   * Find a category.
   *
   * @param id The category.
   * @param locale The locale of the page.
   * @returns The category with its texts for search engines, or null.
   */
  async getCategory(id: string, locale: string): Promise<CategoryDetails | null> {
    const [categories, extras] = await Promise.all([
      this.listCategories(locale),
      this.categoryExtras(),
    ]);
    const category = categories.find((candidate) => candidate.id === id);
    return category
      ? { ...category, seo: translationFor(extras[id]?.seo ?? {}, locale) ?? null }
      : null;
  }

  /** @returns Where the categories are, and what search engines show of them. */
  private async categoryExtras(): Promise<CategoryExtras> {
    const { categories } = await this.backend.call<{ categories: CategoryExtras }>(
      "/store/moduler/categories",
      { cacheTags: [CATALOG_TAG] },
    );
    return categories;
  }

  /**
   * Read the first reviews of a product.
   *
   * @param productId The product.
   * @param limit How many.
   * @returns The reviews, those with photos first.
   */
  listReviews(productId: string, limit = 10): Promise<ReviewPage> {
    return this.backend.call(`/store/moduler/products/${productId}/reviews`, {
      query: { limit },
      cacheTags: [CATALOG_TAG, productTag(productId)],
    });
  }

  /**
   * Suggest products from the same categories.
   *
   * @param product The product being read.
   * @param locale The locale of the page.
   * @param limit How many.
   * @returns Other products.
   */
  async listRelated(product: Product, locale: string, limit = 4): Promise<ProductSummary[]> {
    const [category] = product.categories;
    // With the tag of the lists, one changed product would refresh every product page.
    const { products } = await this.list(
      locale,
      { ...(category && { categoryId: category.id }), limit: limit + 1 },
      [category ? categoryTag(category.id) : LISTS_TAG],
    );
    return products.filter(({ id }) => id !== product.id).slice(0, limit);
  }

  /** @param locale The locale. @param query Which ones. @param tags What refreshes the list. */
  private async list(locale: string, query: ProductQuery, tags: string[]) {
    const { products, count } = await this.read(
      locale,
      {
        limit: query.limit ?? 24,
        offset: query.offset ?? 0,
        order: "-created_at",
        ...(query.categoryId && { category_id: [query.categoryId] }),
        ...(query.ids && { id: query.ids }),
      },
      tags,
    );
    const paths = await this.listPaths(products.map(({ id }) => id));
    return {
      products: products.map((product) => summarize(product, paths[product.id], locale)),
      count,
    };
  }

  /**
   * @param locale The locale.
   * @param query Medusa's filters.
   * @param tags What refreshes the answer, besides a change of the whole catalog.
   * @returns The raw products.
   */
  private async read(locale: string, query: Record<string, unknown>, tags: string[]) {
    const config = await this.config.read();
    const [country_code] = regionOf(config, locale).countries;
    return this.backend.call<{ products: RawProduct[]; count: number }>("/store/products", {
      query: {
        ...query,
        locale,
        fields: LIST_FIELDS,
        region_id: await this.regionId(locale),
        country_code,
      },
      cacheTags: [CATALOG_TAG, ...tags],
    });
  }
}

/** @param variant A variant. @returns Whether it can be bought now. */
function isInStock(variant: RawStock): boolean {
  return (
    !variant.manage_inventory || variant.allow_backorder || (variant.inventory_quantity ?? 0) > 0
  );
}

/** @param variant A variant. @returns Its price, or null when it has none here. */
function priceOf(variant: RawVariant): ProductPrice | null {
  const price = variant.calculated_price;
  if (!price) return null;
  const { calculated_amount: amount, original_amount: original } = price;
  return {
    amount,
    currency: price.currency_code,
    compareAt: original > amount ? original : null,
    lowestPrior: null,
  };
}

/** @param category A raw category. @param extras Where they are. @returns What a link needs. */
function linkTo(
  { id, handle, name }: RawLink,
  extras: CategoryExtras,
  locale: string,
): CategoryLink {
  return { id, handle, name, path: extras[id]?.paths[locale] ?? handle };
}

/** @param product A raw product. @param paths Where it is. @returns What a list shows of it. */
function summarize(product: RawProduct, paths: Paths | undefined, locale: string): ProductSummary {
  const variants = product.variants ?? [];
  const prices = variants.flatMap((variant) => priceOf(variant) ?? []);
  const amounts = new Set(prices.map((price) => price.amount));
  return {
    id: product.id,
    handle: product.handle,
    path: paths?.[locale] ?? product.handle,
    title: product.title,
    subtitle: product.subtitle ?? "",
    image: product.thumbnail ?? product.images?.[0]?.url ?? null,
    price: prices.sort((a, b) => a.amount - b.amount)[0] ?? null,
    hasSeveralPrices: amounts.size > 1,
    inStock: variants.some(isInStock),
  };
}

import { isPath } from "@moduler/contracts";
import type { CategoryDetails, Product, ProductSummary } from "@moduler/contracts/shop";
import { type Backend, BackendError } from "./backend.js";
import { CATALOG_TAG, categoryTag, LISTS_TAG, productTag } from "./cache-tags.js";

/** How many addresses the sitemap asks at once. */
const PAGE = 1000;

/** The last part of the address of something in each language. */
type Paths = Readonly<Record<string, string>>;

/** What an address leads to. */
export interface Located {
  id: string;
  /** The language in which the address is, or was, its own. */
  locale: string;
}

/** Reads a route of a module, for one of its parts of a page. */
export type ModuleReader = <Answer>(
  path: string,
  options?: { query?: Record<string, string | number>; productIds?: readonly string[] },
) => Promise<Answer>;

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
  /** @param backend The backend. */
  constructor(private readonly backend: Pick<Backend, "call">) {}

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
      `/store/addresses/${kind}/${path}`,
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
  getProduct(id: string, locale: string): Promise<Product | null> {
    return this.read(encodeURIComponent(id), id, locale);
  }

  /**
   * Read the product that another one names in its attributes.
   *
   * @param handle Its handle.
   * @param locale The locale of the page.
   * @returns The product, or null when it is not for sale.
   */
  getProductByHandle(handle: string, locale: string): Promise<Product | null> {
    return this.read(`by-handle/${encodeURIComponent(handle)}`, handle, locale);
  }

  /** @returns The product, or null when it is not for sale. */
  private async read(path: string, key: string, locale: string): Promise<Product | null> {
    try {
      return await this.backend.call<Product>(`/store/products/${path}`, {
        query: { locale },
        cacheTags: [CATALOG_TAG, productTag(key)],
      });
    } catch (error) {
      if (error instanceof BackendError && [400, 404].includes(error.status)) return null;
      throw error;
    }
  }

  /**
   * Read what can be bought right now, which the pages may show a few minutes late.
   *
   * @param productId The product.
   * @returns Whether each variant is in stock, by id. Never how many are left.
   * @throws {BackendError} If the product is not for sale, or the backend does not answer.
   */
  async readStock(productId: string): Promise<Record<string, boolean>> {
    const { stock } = await this.backend.call<{ stock: Record<string, boolean> }>(
      `/store/products/${encodeURIComponent(productId)}/stock`,
    );
    return stock;
  }

  /**
   * List the products that visitors want most.
   *
   * @returns The last part of their address in each language, the best-selling first, then the most
   *   recent ones.
   */
  async listBestSellers(): Promise<Paths[]> {
    const { products } = await this.backend.call<{ products: { paths: Paths }[] }>(
      "/store/products/best-sellers",
      { isOwn: true },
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
    let after: string | null = "";
    while (after !== null) {
      const page: { products: { paths: Paths; updated_at: string }[]; next: string | null } =
        await this.backend.call("/store/products/addresses", {
          query: { after, limit: PAGE },
          cacheTags: [CATALOG_TAG, LISTS_TAG],
        });
      addresses.push(
        ...page.products.map(({ paths, updated_at }) => ({ paths, updatedAt: updated_at })),
      );
      after = page.next;
    }
    return addresses;
  }

  /**
   * List the categories.
   *
   * @param locale The locale of the page.
   * @returns Every category, with its parent, its children and its texts for search engines.
   */
  async listCategories(locale: string): Promise<CategoryDetails[]> {
    const { categories } = await this.backend.call<{ categories: CategoryDetails[] }>(
      "/store/categories",
      { query: { locale }, cacheTags: [CATALOG_TAG] },
    );
    return categories;
  }

  /**
   * Find a category.
   *
   * @param id The category.
   * @param locale The locale of the page.
   * @returns The category, or null.
   */
  async getCategory(id: string, locale: string): Promise<CategoryDetails | null> {
    return (await this.listCategories(locale)).find((category) => category.id === id) ?? null;
  }

  /**
   * Read what a module says about products. The answer is kept until one of them changes.
   *
   * @param path A route of a module, such as `reviews/products/prod_1`.
   * @param options What to ask, and the products that it is about.
   * @returns The answer of the module.
   * @throws {BackendError} If the backend refuses.
   */
  readonly readModule: ModuleReader = (path, { query, productIds = [] } = {}) =>
    this.backend.call(`/store/${path}`, {
      query,
      cacheTags: [CATALOG_TAG, ...productIds.map(productTag)],
    });

  /**
   * Suggest products from the same categories.
   *
   * @param product The product being read.
   * @param locale The locale of the page.
   * @param limit How many.
   * @returns Other products.
   */
  async listRelated(
    product: Pick<Product, "id" | "categories">,
    locale: string,
    limit = 4,
  ): Promise<ProductSummary[]> {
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
  private list(
    locale: string,
    { categoryId: category, ...query }: ProductQuery,
    tags: string[],
  ): Promise<{ products: ProductSummary[]; count: number }> {
    return this.backend.call("/store/products", {
      query: { locale, category, ...query },
      cacheTags: [CATALOG_TAG, ...tags],
    });
  }
}

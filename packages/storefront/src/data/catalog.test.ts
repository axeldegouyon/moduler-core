import { describe, expect, it, vi } from "vitest";
import { liveConfig } from "../testing/fixtures.js";
import { type Backend, BackendError, type BackendRequest } from "./backend.js";
import { Catalog } from "./catalog.js";

const variant = (id: string, amount: number, original = amount, stock = 5) => ({
  id,
  sku: id,
  title: id,
  manage_inventory: true,
  allow_backorder: false,
  inventory_quantity: stock,
  options: [{ value: id, option: { title: "Size" } }],
  calculated_price: { calculated_amount: amount, original_amount: original, currency_code: "eur" },
});
const PRODUCT = {
  id: "prod_1",
  handle: "lamp",
  title: "Lamp",
  subtitle: null,
  description: null,
  thumbnail: null,
  metadata: {
    subscription_intervals_days: [60, 30],
    attributes: { colour: "oak", care: "dry" },
    attribute_translations: { fr: { colour: "chêne" } },
  },
  images: [{ url: "https://img.test/1.webp" }],
  categories: [{ id: "cat_1", handle: "lamps", name: "Lamps" }],
  options: [{ title: "Size" }],
  variants: [variant("L", 30, 30, 0), variant("S", 20, 25)],
};

function catalogOf(answers: Record<string, unknown>) {
  const calls: { path: string; query: Record<string, unknown>; tags?: readonly string[] }[] = [];
  const backend = {
    call: async (path: string, { query = {}, cacheTags: tags }: BackendRequest) => {
      calls.push({ path, query, tags });
      return answers[path];
    },
  } as Backend;
  return { calls, catalog: new Catalog(backend, liveConfig()) };
}

const PATHS = { en: "oak-lamp", fr: "lampe", "fr-BE": "lampe" };
const EXTRAS = {
  "/store/moduler/products/paths": { paths: { prod_1: PATHS } },
  "/store/moduler/categories": {
    categories: { cat_1: { paths: { en: "lamps", fr: "lampes", "fr-BE": "lampes" }, seo: {} } },
  },
};
const REGIONS = {
  "/store/regions": {
    regions: [
      { id: "reg_be", countries: [{ iso_2: "be" }] },
      { id: "reg_eu", countries: [{ iso_2: "fr" }] },
    ],
  },
};

describe("Catalog", () => {
  it("reads a product with its price before the sale and the lowest one of 30 days", async () => {
    const { catalog, calls } = catalogOf({
      ...REGIONS,
      ...EXTRAS,
      "/store/products": { products: [PRODUCT], count: 1 },
      "/store/moduler/products/prod_1": {
        paths: PATHS,
        safety: null,
        claims: [],
        lowest_prior_prices: { S: 19, L: 28 },
        offers: { S: { tiers: [{ from: 3, amount: 17 }], components: [] } },
        rating: { count: 0, average: null },
      },
    });
    const product = (await catalog.getProduct("prod_1", "fr-BE"))!;
    expect(calls.find((call) => call.path === "/store/products")!.query).toMatchObject({
      region_id: "reg_be",
      country_code: "be",
      locale: "fr-BE",
    });
    expect(product).toMatchObject({
      path: "lampe",
      paths: PATHS,
      categories: [{ id: "cat_1", handle: "lamps", path: "lampes" }],
      price: { amount: 20, compareAt: 25 },
      hasSeveralPrices: true,
      inStock: true,
      subscriptionIntervals: [30, 60],
      image: "https://img.test/1.webp",
      options: [{ title: "Size", values: ["L", "S"] }],
      attributes: { colour: "chêne", care: "dry" },
    });
    const [large, small] = product.variants;
    expect(small).toMatchObject({
      price: { compareAt: 25, lowestPrior: 19 },
      tiers: [{ from: 3, amount: 17 }],
    });
    // The lowest price is about sales only.
    expect(large).toMatchObject({ inStock: false, price: { compareAt: null, lowestPrior: null } });
  });

  it("reads every category, in the language of the page", async () => {
    const SEO = { title: "Les dernières lampes", description: null };
    const calls: Record<string, unknown>[] = [];
    const backend = {
      call: async (path: string, { query = {} }: BackendRequest) => {
        if (path === "/store/moduler/categories") {
          return {
            categories: { last: { paths: { en: "last", fr: "derniere" }, seo: { fr: SEO } } },
          };
        }
        calls.push(query);
        const last = { id: "last", handle: "last", name: "Dernière" };
        return { count: 101, product_categories: query.offset === 100 ? [last] : [] };
      },
    } as unknown as Backend;
    const catalog = new Catalog(backend, liveConfig());
    expect(await catalog.getCategory("last", "fr")).toMatchObject({
      name: "Dernière",
      path: "derniere",
      paths: { en: "last" },
      seo: SEO,
    });
    expect(calls).toMatchObject([
      { offset: 0, locale: "fr" },
      { offset: 100, locale: "fr" },
    ]);
  });

  it("answers null for a product that does not exist", async () => {
    const { catalog } = catalogOf({ ...REGIONS, "/store/products": { products: [], count: 0 } });
    expect(await catalog.getProduct("nothing", "en")).toBeNull();
    expect(await catalog.getProductByHandle("nothing", "en")).toBeNull();
    // It became a draft between the two answers.
    const drafted = catalogOf({ ...REGIONS, "/store/products": { products: [PRODUCT], count: 1 } });
    const { call } = drafted.catalog["backend"];
    vi.spyOn(drafted.catalog["backend"], "call").mockImplementation(async (path, request) => {
      if (path.startsWith("/store/moduler/products/")) throw new BackendError(404, "Unknown");
      return call(path, request) as never;
    });
    expect(await drafted.catalog.getProduct("prod_1", "en")).toBeNull();
  });

  it("asks what an address leads to, but not for what cannot be one", async () => {
    const found = { id: "prod_1", locale: "fr" };
    const { catalog, calls } = catalogOf({ "/store/moduler/addresses/products/lampe": { found } });
    expect(await catalog.locate("products", "lampe", "en")).toEqual(found);
    expect(calls).toMatchObject([{ query: { locale: "en" }, tags: ["catalog", "product:lampe"] }]);
    expect(await catalog.locate("products", "..%2Fadmin", "en")).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("lists where every product is, for the sitemap", async () => {
    const { catalog } = catalogOf({
      ...EXTRAS,
      "/store/products": {
        products: [
          { id: "prod_1", updated_at: "2026-01-01" },
          { id: "prod_gone", updated_at: "2026-01-01" },
        ],
        count: 2,
      },
    });
    expect(await catalog.listAddresses()).toEqual([{ paths: PATHS, updatedAt: "2026-01-01" }]);
  });

  it("explains that the store was not seeded", async () => {
    const { catalog } = catalogOf({ "/store/regions": { regions: [] } });
    await expect(catalog.regionId("en")).rejects.toThrow("seed the store first");
  });

  it("does not ask for an empty list of products", async () => {
    const { catalog, calls } = catalogOf({});
    expect(await catalog.listProducts("en", { ids: [] })).toEqual({ products: [], count: 0 });
    expect(calls).toEqual([]);
  });

  it("does not suggest the product being read", async () => {
    const { catalog } = catalogOf({
      ...REGIONS,
      ...EXTRAS,
      "/store/products": { products: [PRODUCT, { ...PRODUCT, id: "prod_2" }], count: 2 },
    });
    const related = await catalog.listRelated({ id: "prod_1", categories: [] } as never, "en");
    expect(related.map((product) => product.id)).toEqual(["prod_2"]);
  });

  it("refreshes a product page alone, and each list with any product", async () => {
    const { catalog, calls } = catalogOf({
      ...REGIONS,
      ...EXTRAS,
      "/store/products": { products: [PRODUCT], count: 1 },
      "/store/moduler/products/prod_1": { offers: {}, lowest_prior_prices: {}, paths: PATHS },
    });
    const tags = async (read: () => Promise<unknown>) => {
      calls.length = 0;
      await read();
      const shared = ["/store/regions", "/store/moduler/categories"];
      return calls.filter(({ path }) => !shared.includes(path)).map((call) => call.tags);
    };
    const own = ["catalog", "product:prod_1"];
    expect(await tags(() => catalog.getProduct("prod_1", "en"))).toEqual([own, own]);
    // Each list also asks where its products are.
    const lists = [["catalog", "catalog:lists"], own];
    expect(await tags(() => catalog.listProducts("en", { categoryId: "cat_1" }))).toEqual(lists);
    expect(await tags(() => catalog.listProducts("en"))).toEqual(lists);
    expect(await tags(() => catalog.listProducts("en", { ids: ["a", "b"] }))).toEqual([
      ["catalog", "product:a", "product:b"],
      own,
    ]);
    const related = (categories: object[]) =>
      tags(() => catalog.listRelated({ id: "prod_1", categories } as never, "en"));
    expect(await related([{ id: "cat_1" }])).toEqual([["catalog", "category:cat_1"], own]);
    expect(await related([])).toEqual(lists);
  });

  it("reads the stock of now without any cache, and only says yes or no", async () => {
    const { catalog, calls } = catalogOf({
      "/store/products/prod_1": {
        product: {
          variants: [
            variant("S", 20, 20, 3),
            variant("L", 30, 30, 0),
            { ...variant("XL", 30, 30, 0), allow_backorder: true },
          ],
        },
      },
    });
    expect(await catalog.readStock("prod_1")).toEqual({ S: true, L: false, XL: true });
    expect(calls[0]!.tags).toBeUndefined();
  });
});

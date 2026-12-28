import type { ChangedProducts } from "../changed-products";
import { REVALIDATE_HEADER, StorefrontCache } from "../storefront-cache";

const logger = { warn: jest.fn() };
const FOUND: ChangedProducts = {
  products: [{ id: "prod_1", handle: "lamp", paths: [{ locale: "en", path: "oak-lamp" }] }],
  categories: [{ id: "cat_1", paths: [{ locale: "en", path: "lamps" }] }],
};
const findProducts = jest.fn(async (): Promise<ChangedProducts | null> => FOUND);
const cacheWith = (http: jest.Mock, secret: string | undefined = "secret") =>
  new StorefrontCache({
    storefrontUrl: "http://storefront",
    secret,
    logger,
    findProducts,
    http: http as typeof fetch,
    gatherMs: 5,
  });
const accept = () => jest.fn(async (_url: string, _init: RequestInit) => new Response());

describe("StorefrontCache", () => {
  beforeEach(() => jest.clearAllMocks());

  it("refreshes once for the changes that come together, and again for a later one", async () => {
    const http = accept();
    const cache = cacheWith(http);
    await Promise.all([cache.expireCatalog(), cache.expireCatalog(), cache.expireCatalog()]);
    expect(http).toHaveBeenCalledTimes(1);
    expect(http).toHaveBeenCalledWith(
      "http://storefront/api/store/revalidate?what=catalog",
      expect.objectContaining({ headers: { [REVALIDATE_HEADER]: "secret" } }),
    );
    await cache.expireCatalog();
    expect(http).toHaveBeenCalledTimes(2);
  });

  it("names the only products that changed, all at once", async () => {
    const http = accept();
    const cache = cacheWith(http);
    await Promise.all([
      cache.expireCatalog({ productIds: ["prod_1"] }),
      cache.expireCatalog({ variantIds: ["variant_1"] }),
      cache.expireCatalog({ productIds: ["prod_1", "prod_2"] }),
    ]);
    expect(findProducts.mock.calls).toEqual([
      [{ productIds: ["prod_1", "prod_2"], variantIds: ["variant_1"] }],
    ]);
    expect(http.mock.calls.map(([, init]) => JSON.parse(init.body as string))).toEqual([FOUND]);
  });

  it("refreshes everything after another change, whatever came with it, then starts again", async () => {
    const http = accept();
    const cache = cacheWith(http);
    await Promise.all([
      cache.expireCatalog({ productIds: ["prod_1"] }),
      cache.expireCatalog(),
      cache.expireCatalog({ productIds: ["prod_2"] }),
    ]);
    expect(findProducts).not.toHaveBeenCalled();
    expect(http.mock.lastCall![1].body).toBeUndefined();
    await cache.expireCatalog({ productIds: ["prod_1"] });
    expect(findProducts).toHaveBeenCalledWith({ productIds: ["prod_1"], variantIds: [] });
  });

  it("refreshes everything when the products cannot be named", async () => {
    const http = accept();
    const cache = cacheWith(http);
    findProducts.mockResolvedValueOnce(null);
    await cache.expireCatalog({ productIds: ["prod_1"] });
    findProducts.mockRejectedValueOnce(new Error("database"));
    await cache.expireCatalog({ productIds: ["prod_1"] });
    expect(http.mock.calls.map(([, init]) => init.body)).toEqual([undefined, undefined]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it("says at once that a setting changed", async () => {
    const http = accept();
    await cacheWith(http).expireSettings();
    expect(http).toHaveBeenCalledWith(
      "http://storefront/api/store/revalidate?what=settings",
      expect.anything(),
    );
  });

  it("only reports a storefront that is down or refuses", async () => {
    await cacheWith(jest.fn(async () => Promise.reject(new Error("down")))).expireCatalog();
    await cacheWith(jest.fn(async () => new Response(null, { status: 401 }))).expireCatalog();
    expect(logger.warn.mock.calls).toEqual([
      ["The storefront did not answer the refresh"],
      ["The storefront refused to refresh (401)"],
    ]);
  });

  it("does nothing without a secret", async () => {
    const http = accept();
    await cacheWith(http, "").expireCatalog();
    expect(http).not.toHaveBeenCalled();
  });
});

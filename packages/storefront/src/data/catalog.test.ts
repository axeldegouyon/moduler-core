import { describe, expect, it } from "vitest";
import { product } from "../testing/fixtures.js";
import { type Backend, BackendError, type BackendRequest } from "./backend.js";
import { Catalog } from "./catalog.js";

/** @param answers What the backend answers, by path. @returns The catalog, and what it asked. */
function catalogOf(answers: Record<string, unknown>) {
  const calls: { path: string; query: BackendRequest["query"]; tags?: readonly string[] }[] = [];
  const call = async (path: string, { query, cacheTags: tags }: BackendRequest = {}) => {
    calls.push({ path, query, tags });
    if (path in answers) return answers[path];
    throw new BackendError(404, "Unknown");
  };
  return { calls, catalog: new Catalog({ call } as Pick<Backend, "call">) };
}

const PATHS = { en: "oak-lamp", fr: "lampe" };

describe("Catalog", () => {
  it("reads a product by its id or its handle, and answers null when nobody may see it", async () => {
    const { catalog, calls } = catalogOf({
      "/store/products/prod_1": product,
      "/store/products/by-handle/lamp": product,
    });
    expect(await catalog.getProduct("prod_1", "fr")).toBe(product);
    expect(await catalog.getProductByHandle("lamp", "en")).toBe(product);
    expect(calls).toEqual([
      {
        path: "/store/products/prod_1",
        query: { locale: "fr" },
        tags: ["catalog", "product:prod_1"],
      },
      {
        path: "/store/products/by-handle/lamp",
        query: { locale: "en" },
        tags: ["catalog", "product:lamp"],
      },
    ]);
    expect(await catalog.getProduct("nothing", "en")).toBeNull();
    // What cannot be the name of a product never leads to another route.
    expect(await catalog.getProduct("../admin", "en")).toBeNull();
    expect(calls.at(-1)!.path).toBe("/store/products/..%2Fadmin");
  });

  it("finds a category in the language of the page", async () => {
    const category = { id: "cat_1", name: "Lampes", path: "lampes" };
    const { catalog, calls } = catalogOf({ "/store/categories": { categories: [category] } });
    expect(await catalog.getCategory("cat_1", "fr")).toBe(category);
    expect(await catalog.getCategory("cat_2", "fr")).toBeNull();
    expect(calls[0]).toMatchObject({ query: { locale: "fr" }, tags: ["catalog"] });
  });

  it("asks what an address leads to, but not for what cannot be one", async () => {
    const found = { id: "prod_1", locale: "fr" };
    const { catalog, calls } = catalogOf({ "/store/addresses/products/lampe": { found } });
    expect(await catalog.locate("products", "lampe", "en")).toEqual(found);
    expect(calls).toMatchObject([{ query: { locale: "en" }, tags: ["catalog", "product:lampe"] }]);
    expect(await catalog.locate("products", "..%2Fadmin", "en")).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("lists where every product is, one page after the other", async () => {
    const page = (id: string, next: string | null) => ({
      products: [{ id, paths: PATHS, updated_at: "2026-01-01" }],
      next,
    });
    const pages = [page("a", "a"), page("b", null)];
    const asked: unknown[] = [];
    const call = async (_path: string, { query }: BackendRequest) => {
      asked.push(query!.after);
      return pages.shift();
    };
    const catalog = new Catalog({ call } as Pick<Backend, "call">);
    const address = { paths: PATHS, updatedAt: "2026-01-01" };
    expect(await catalog.listAddresses()).toEqual([address, address]);
    expect(asked).toEqual(["", "a"]);
  });

  it("refreshes a product page alone, and each list with any product", async () => {
    const answer = { products: [{ id: "prod_1" }, { id: "prod_2" }], count: 2 };
    const { catalog, calls } = catalogOf({ "/store/products": answer });
    const tags = async (read: () => Promise<unknown>) => {
      await read();
      return calls.at(-1)!.tags;
    };
    const lists = ["catalog", "catalog:lists"];
    expect(await tags(() => catalog.listProducts("en"))).toEqual(lists);
    expect(await tags(() => catalog.listProducts("en", { categoryId: "cat_1" }))).toEqual(lists);
    expect(calls.at(-1)!.query).toEqual({ locale: "en", category: "cat_1" });
    expect(await tags(() => catalog.listProducts("en", { ids: ["a", "b"] }))).toEqual([
      "catalog",
      "product:a",
      "product:b",
    ]);
    const related = (categories: object[]) =>
      tags(() => catalog.listRelated({ id: "prod_1", categories } as never, "en"));
    expect(await related([{ id: "cat_1" }])).toEqual(["catalog", "category:cat_1"]);
    expect(await related([])).toEqual(lists);
  });

  it("does not suggest the product being read, and asks nothing for an empty list", async () => {
    const answer = { products: [{ id: "prod_1" }, { id: "prod_2" }], count: 2 };
    const { catalog, calls } = catalogOf({ "/store/products": answer });
    const related = await catalog.listRelated({ id: "prod_1", categories: [] }, "en");
    expect(related).toEqual([{ id: "prod_2" }]);
    calls.length = 0;
    expect(await catalog.listProducts("en", { ids: [] })).toEqual({ products: [], count: 0 });
    expect(calls).toEqual([]);
  });

  it("reads the stock of now without any cache", async () => {
    const stock = { S: true, L: false };
    const { catalog, calls } = catalogOf({ "/store/products/prod_1/stock": { stock } });
    expect(await catalog.readStock("prod_1")).toEqual(stock);
    expect(calls[0]!.tags).toBeUndefined();
    await expect(catalog.readStock("prod_draft")).rejects.toMatchObject({ status: 404 });
  });
});

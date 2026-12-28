import { describe, expect, it } from "vitest";
import { translationFor } from "./catalog.js";
import { storeFileSchema } from "./store-file.js";

const variant = (sku: string, over = {}) => ({
  sku,
  title: sku,
  weightG: 100,
  prices: { eur: 10 },
  ...over,
});
const product = (handle: string, variants: object[], over = {}) => ({
  handle,
  title: handle,
  variants,
  ...over,
});
const problems = (file: object) =>
  storeFileSchema
    .safeParse({ type: "product", ...file })
    .error?.issues.map((issue) => issue.path.join(".")) ?? [];

describe("the products of a file", () => {
  it("accepts typed attributes and a bundle without a weight", () => {
    const file = {
      attributes: [{ key: "materials", label: "Materials", type: "list" }],
      products: [
        product("mug", [variant("MUG")], { attributes: { materials: ["clay"] } }),
        product("set", [
          variant("SET", { weightG: undefined, components: [{ sku: "MUG", quantity: 2 }] }),
        ]),
      ],
    };
    expect(problems(file)).toEqual([]);
  });

  it.each([
    [
      "a repeated handle",
      [product("a", [variant("A")]), product("a", [variant("B")])],
      "products.1.handle",
    ],
    ["a repeated SKU", [product("a", [variant("A"), variant("A")])], "products.0.variants.1.sku"],
    [
      "a published variant without weight",
      [product("a", [variant("A", { weightG: undefined })])],
      "products.0.variants.0.weightG",
    ],
    [
      "an unknown component",
      [product("a", [variant("A", { components: [{ sku: "X", quantity: 1 }] })])],
      "products.0.variants.0.components",
    ],
    [
      "an undefined attribute",
      [product("a", [variant("A")], { attributes: { size: 1 } })],
      "products.0.attributes.size",
    ],
    [
      "an undefined attribute in another language",
      [product("a", [variant("A")], { translations: { fr: { attributes: { size: 1 } } } })],
      "products.0.translations.fr.attributes.size",
    ],
    [
      "an address that two products have",
      ["a", "b"].map((one) => product(one, [variant(one)], { seo: { fr: { path: "tasse" } } })),
      "products.1.seo.fr.path",
    ],
  ])("rejects %s", (_name, products, path) => expect(problems({ products })).toContain(path));

  it("leaves the categories to the store, which may have them", () => {
    const products = [product("a", [variant("A")], { categories: ["not-in-this-file"] })];
    expect(problems({ products })).toEqual([]);
  });

  it("rejects an attribute of the wrong type", () => {
    const attributes = [{ key: "size", label: "Size", type: "number" }];
    const products = [product("a", [variant("A")], { attributes: { size: "big" } })];
    expect(problems({ attributes, products })).toEqual(["products.0.attributes.size"]);
  });
});

describe("translationFor", () => {
  it("falls back on the language without its country", () => {
    const translations = { fr: "tasse", "fr-CA": "gobelet" };
    expect(translationFor(translations, "fr-CA")).toBe("gobelet");
    expect(translationFor(translations, "fr-BE")).toBe("tasse");
    expect(translationFor(translations, "de")).toBeUndefined();
  });
});

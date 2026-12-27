import { describe, expect, it } from "vitest";
import { onlyKind, picturesOfPage, STORE_FILE_KINDS, storeFileSchema } from "./store-file.js";

const page = (path: string, over = {}) => ({ texts: { en: { path, title: path } }, ...over });
const problems = (file: unknown) =>
  storeFileSchema.safeParse(file).error?.issues.map((issue) => issue.path.join(".")) ?? [];

describe("the file of a store", () => {
  it("can hold only one kind of data, and fills what is left out", () => {
    const file = storeFileSchema.parse({ customers: [{ email: "Ada@Example.com" }] });
    expect(file).toMatchObject({ products: [], pages: [] });
    expect(file.customers[0]).toMatchObject({ email: "ada@example.com", addresses: [] });
    expect(file.customers[0]!.marketing).toBeUndefined();
    expect(storeFileSchema.parse({ pages: [page("about")] }).pages[0]).toMatchObject({
      ...{ type: "PAGE", published: true, role: null, hero: null },
    });
  });

  it.each([
    [
      "two pages with one use",
      { pages: [page("a", { role: "terms" }), page("b", { role: "terms" })] },
      "pages.1.role",
    ],
    ["two pages with one address", { pages: [page("a"), page("a")] }, "pages.1.texts.en.path"],
    ["a page without a text", { pages: [{ texts: {} }] }, "pages.0.texts"],
    [
      "a customer twice",
      { customers: [{ email: "a@b.fr" }, { email: "A@b.fr" }] },
      "customers.1.email",
    ],
    [
      "a picture outside of its folder",
      { pictures: [{ id: "a", file: "../a.png" }] },
      "pictures.0.file",
    ],
    [
      "a picture twice",
      {
        pictures: [
          { id: "a", file: "a.png" },
          { id: "a", file: "b.png" },
        ],
      },
      "pictures.1.id",
    ],
    ["a password", { customers: [{ email: "a@b.fr", password: "x" }] }, "customers.0"],
    ["orders", { orders: [] }, ""],
  ])("refuses %s", (_name, file, path) => expect(problems(file)).toContain(path));

  it("knows the pictures that a page shows", () => {
    const content = "![A mug](media:mug)\n![Again](media:mug)";
    const [first] = storeFileSchema.parse({
      pages: [{ hero: "top", texts: { en: { path: "a", title: "A", content } } }],
    }).pages;
    expect(picturesOfPage(first!)).toEqual(["top", "mug"]);
  });
});

describe("one kind of a file", () => {
  it("keeps the lists of this kind, and the mistakes that nobody knows", () => {
    const file = { products: [1], words: {}, pages: [2], pictures: [3], customers: [4], other: 5 };
    expect(onlyKind(file, "product")).toEqual({ products: [1], words: {}, other: 5 });
    expect(onlyKind(file, "page")).toEqual({ pages: [2], pictures: [3], other: 5 });
    expect(onlyKind(file, "customer")).toEqual({ customers: [4], other: 5 });
    expect(STORE_FILE_KINDS).toEqual(["product", "page", "customer"]);
  });
});

import { describe, expect, it } from "vitest";
import {
  picturesOfPage,
  STORE_FILE_TYPES,
  type StoreFileOf,
  type StoreFileType,
  storeFileSchema,
} from "./store-file.js";

const page = (path: string, over = {}) => ({ texts: { en: { path, title: path } }, ...over });
const problems = (file: unknown) =>
  storeFileSchema.safeParse(file).error?.issues.map((issue) => issue.path.join(".")) ?? [];
const parse = <Type extends StoreFileType>(type: Type, lists: object) =>
  storeFileSchema.parse({ type, ...lists }) as StoreFileOf<Type>;

/** What better-auth writes: a salt, then the key that scrypt derives from the password. */
const hash = "0a".repeat(16) + ":" + "b1".repeat(64);
const operator = (over = {}) => ({
  ...{ email: "Owner@Example.com", role: "OWNER", passwordHash: hash },
  ...over,
});

describe("the file of a store", () => {
  it("fills what is left out", () => {
    const { customers, operators } = parse("account", {
      customers: [{ email: "Ada@Example.com" }],
      operators: [operator()],
    });
    expect(customers[0]).toMatchObject({ email: "ada@example.com", addresses: [] });
    expect(customers[0]!.marketing).toBeUndefined();
    expect(operators[0]).toMatchObject({ email: "owner@example.com", name: "" });
    expect(parse("page", { pages: [page("about")] }).pages[0]).toMatchObject({
      ...{ type: "PAGE", published: true, role: null, hero: null },
    });
    for (const type of STORE_FILE_TYPES) expect(problems({ type })).toEqual([]);
  });

  it.each([
    ["no type", { products: [] }, "type"],
    ["another type", { type: "order" }, "type"],
    ["the lists of another type", { type: "product", pages: [] }, ""],
    [
      "two pages with one use",
      { type: "page", pages: [page("a", { role: "terms" }), page("b", { role: "terms" })] },
      "pages.1.role",
    ],
    [
      "two pages with one address",
      { type: "page", pages: [page("a"), page("a")] },
      "pages.1.texts.en.path",
    ],
    ["a page without a text", { type: "page", pages: [{ texts: {} }] }, "pages.0.texts"],
    [
      "a category twice",
      { type: "category", categories: ["a", "a"].map((handle) => ({ handle, name: "A" })) },
      "categories.1.handle",
    ],
    [
      "a customer twice",
      { type: "account", customers: [{ email: "a@b.fr" }, { email: "A@b.fr" }] },
      "customers.1.email",
    ],
    [
      "a picture outside of its folder",
      { type: "page", pictures: [{ id: "a", file: "../a.png" }] },
      "pictures.0.file",
    ],
    [
      "a picture twice",
      {
        type: "page",
        pictures: [
          { id: "a", file: "a.png" },
          { id: "a", file: "b.png" },
        ],
      },
      "pictures.1.id",
    ],
    [
      "the password of a customer, who has none",
      { type: "account", customers: [{ email: "a@b.fr", passwordHash: hash }] },
      "customers.0",
    ],
    [
      "another role",
      { type: "account", operators: [operator({ role: "ROOT" })] },
      "operators.0.role",
    ],
  ])("refuses %s", (_name, file, path) => expect(problems(file)).toContain(path));

  it.each([
    ["a password that is no hash", "correct horse battery staple"],
    ["another hash", "$2b$10$abcdefghijklmnopqrstuuJ1h3JX0q0gC1"],
    ["half a hash", hash.slice(0, 64)],
    ["a hash with something after it", `${hash}00`],
  ])("refuses %s", (_name, passwordHash) => {
    const file = { type: "account", operators: [operator({ passwordHash })] };
    expect(problems(file)).toEqual(["operators.0.passwordHash"]);
  });

  it("knows the pictures that a page shows", () => {
    const content = "![A mug](media:mug)\n![Again](media:mug)";
    const [first] = parse("page", {
      pages: [{ hero: "top", texts: { en: { path: "a", title: "A", content } } }],
    }).pages;
    expect(picturesOfPage(first!)).toEqual(["top", "mug"]);
  });
});

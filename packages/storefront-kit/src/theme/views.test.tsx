import { redirect } from "next/navigation";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Page, PageSummary } from "../pages/page-library.js";
import type { Storefront } from "../server.js";
import { product, reviews, storeConfig } from "../testing/fixtures.js";
import { THEME_TOKENS } from "./contract.js";
import {
  blogView,
  categoryView,
  contentView,
  homeView,
  landingView,
  productView,
  readContext,
} from "./views.js";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const lamps = { id: "cat_1", handle: "lamps", name: "Lamps", description: "All lamps" };
const part = { product_id: "prod_1", title: "Wooden lamp", quantity: 2 };
const bundle = {
  ...product,
  id: "prod_2",
  handle: "evening-set",
  title: "Evening set",
  variants: [{ ...product.variants[0]!, components: [part] }],
};
const lamp = { ...product, attributes: { bundle: "evening-set" } };

/** @returns An article or another page, in English. */
const page = (slug: string, kind: string, over: Partial<Page> = {}) =>
  ({
    slug,
    kind,
    title: slug,
    description: "",
    tags: [],
    products: [],
    hero: null,
    seo: null,
    paths: { en: slug },
    body: "",
    ...over,
  }) as unknown as Page;
const PAGES = [
  page("blog/care", "blog"),
  page("blog/clean", "blog", { tags: ["oak"] }),
  page("blog/choose", "blog", {
    tags: ["oak"],
    category: "lamps",
    products: ["wooden-lamp", "gone"],
    hero: { url: "/static/a.webp", width: 30, height: 20, alt: "A lit lamp" },
    paths: { en: "blog/choose", fr: "blog/choisir" },
  } as Partial<Page>),
  page("terms", "legal"),
];

const listProducts = vi.fn(async () => ({ products: [lamp], count: 30 }));
const store = {
  readConfig: async () => storeConfig(),
  catalog: {
    listCategories: async () => [lamps],
    listProducts,
    listRelated: async () => [bundle],
    listReviews: async () => reviews,
    getProduct: async (handle: string) =>
      [lamp, bundle].find((item) => item.handle === handle) ?? null,
    getCategory: async (handle: string) => (handle === "lamps" ? lamps : null),
  },
  pages: {
    list: async (locale: string): Promise<PageSummary[]> => (locale === "en" ? PAGES : []),
    find: async (_locale: string, slug: string) => PAGES.find((one) => one.slug === slug) ?? null,
    moved: async (_locale: string, slug: string) => (slug === "blog/old" ? "blog/choose" : null),
  },
} as unknown as Storefront;

/** @returns What a theme receives; a text is shown by its key. */
const open = () => readContext(store, { locale: "en", t: (key) => key, paymentMethods: ["Visa"] });

describe("the pages prepared for a theme", () => {
  beforeEach(() => void listProducts.mockClear());

  it("share the store, its categories and its pages", async () => {
    const context = await open();
    expect(context.categories).toEqual([lamps]);
    expect(context.pages).toHaveLength(4);
    expect([context.href("/"), context.href("/cart")]).toEqual(["/en", "/en/cart"]);
  });

  it("give the articles to the home page, and not the legal pages", async () => {
    const { props } = await homeView(store, await open(), { title: "Home", description: "" });
    expect(props.articles.map(({ slug }) => slug)).not.toContain("terms");
    expect(props.articles).toHaveLength(3);
  });

  it("give a product its bundle, its reviews and what search engines read", async () => {
    const view = (await productView(store, await open(), "wooden-lamp"))!;
    expect(view.props).toMatchObject({ bundle: { id: "prod_2" }, reviews, related: [bundle] });
    expect(view.data).toMatchObject([{ "@type": "Product" }, { "@type": "BreadcrumbList" }]);
    expect(await productView(store, await open(), "none")).toBeNull();
  });

  it("keep the landing page for bundles, and out of search engines", async () => {
    const view = (await landingView(store, await open(), "evening-set"))!;
    expect(view.metadata.robots).toMatchObject({ index: false });
    expect(listProducts).toHaveBeenCalledWith("en", { ids: ["prod_1"] });
    expect(await landingView(store, await open(), "wooden-lamp")).toBeNull();
    expect(await landingView(store, await open(), "none")).toBeNull();
  });

  it("cut a category in pages, and know no other page", async () => {
    const context = await open();
    const view = (await categoryView(store, context, "lamps", 2))!;
    expect(view.props).toMatchObject({ page: 2, pageCount: 2 });
    expect(view.metadata.title).toBe("Lamps (2)");
    expect(listProducts).toHaveBeenCalledWith("en", { categoryId: "cat_1", limit: 24, offset: 24 });
    for (const number of [0, 1.5, 3]) {
      expect(await categoryView(store, context, "lamps", number)).toBeNull();
    }
    expect(await categoryView(store, context, "none")).toBeNull();
  });

  it("list the blog in the languages that have articles", async () => {
    const context = await open();
    const view = (await blogView(store, context, { title: "Blog" }))!;
    expect(view.metadata.alternates!.languages).toEqual({
      en: "/en/blog",
      "x-default": "/en/blog",
    });
    expect(await blogView(store, { ...context, pages: [] }, { title: "Blog" })).toBeNull();
  });

  it("suggest the articles with the same tags first", async () => {
    const view = (await contentView(store, await open(), "blog/choose"))!;
    expect(view.props.suggestions.map(({ slug }) => slug)).toEqual(["blog/clean", "blog/care"]);
    // A product that is gone leaves no hole.
    expect(view.props.products.map(({ id }) => id)).toEqual(["prod_1"]);
    expect(view.props.category).toEqual(lamps);
    expect(view.metadata.openGraph).toMatchObject({ images: ["/static/a.webp"] });
    expect(view.data).toMatchObject([{ "@type": "BlogPosting" }, { "@type": "BreadcrumbList" }]);
  });

  it("send the visitor of an old address to the new one", async () => {
    const context = await open();
    expect(await contentView(store, context, "none")).toBeNull();
    expect(redirect).not.toHaveBeenCalled();
    await contentView(store, context, "blog/old");
    expect(redirect).toHaveBeenCalledExactlyOnceWith("/en/blog/choose");
  });
});

describe("the stylesheet of the kit", () => {
  it("only draws with the variables that themes promise", () => {
    const file = join(import.meta.dirname, "../../styles/index.css");
    const used = readFileSync(file, "utf8").matchAll(/var\((--[a-z0-9-]+)\)/g);
    const unknown = new Set([...used].map((match) => match[1]!));
    for (const token of THEME_TOKENS) unknown.delete(token);
    expect([...unknown]).toEqual([]);
  });
});

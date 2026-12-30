import type { ThemeContent } from "@moduler/contracts";
import { render } from "@testing-library/react";
import { permanentRedirect } from "next/navigation";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Page, PageSummary } from "../pages/page-library.js";
import type { Storefront } from "../server.js";
import { product, storeConfig } from "../testing/fixtures.js";
import { type ThemeContext, THEME_TOKENS } from "./contract.js";
import {
  articlesView,
  categoryView,
  contentView,
  homeView,
  landingView,
  productView,
  readContext,
} from "./views.js";

vi.mock("next/navigation", () => ({ permanentRedirect: vi.fn() }));

const lamps = {
  id: "cat_1",
  handle: "lamps",
  name: "Lamps",
  description: "All lamps",
  path: "lamps",
  paths: { en: "lamps", fr: "lampes" },
};
const part = { product_id: "prod_1", title: "Wooden lamp", quantity: 2 };
const bundle = {
  ...product,
  id: "prod_2",
  handle: "evening-set",
  path: "evening-set",
  paths: { en: "evening-set", fr: "lot-du-soir" },
  title: "Evening set",
  variants: [{ ...product.variants[0]!, components: [part] }],
};
const lamp = { ...product, attributes: { bundle: "evening-set" } };

/** @returns An article or another page, in English. */
const page = (slug: string, kind: string, over: Partial<Page> = {}) =>
  ({
    locale: "en",
    slug,
    kind,
    title: slug,
    description: "",
    tags: [],
    hero: null,
    seo: null,
    paths: { en: slug },
    body: "",
    ...over,
  }) as unknown as Page;
const PAGES = [
  page("article/care", "article"),
  page("article/clean", "article", { tags: ["oak"] }),
  page("article/choose", "article", {
    tags: ["oak"],
    hero: { url: "/static/a.webp", width: 30, height: 20, alt: "A lit lamp" },
    paths: { en: "article/choose", fr: "article/choisir" },
  } as Partial<Page>),
  page("terms", "legal"),
];

/** What each address leads to: the last ones are old, or in another language. */
const ADDRESSES: Record<string, { id: string; locale: string }> = {
  "wooden-lamp": { id: "prod_1", locale: "en" },
  "evening-set": { id: "prod_2", locale: "en" },
  lamps: { id: "cat_1", locale: "en" },
  "pine-lamp": { id: "prod_1", locale: "en" },
  "lampe-en-bois": { id: "prod_1", locale: "fr" },
  lights: { id: "cat_1", locale: "en" },
};
const listProducts = vi.fn(async () => ({ products: [lamp], count: 30 }));
const store = {
  readConfig: async () => storeConfig(),
  // A text is shown by its key.
  readShop: async () => ({ t: (key: string) => key, pictures: {} }),
  catalog: {
    listCategories: async () => [lamps],
    listProducts,
    listRelated: async () => [bundle],
    readModule: async () => ({}),
    locate: async (_kind: string, path: string) => ADDRESSES[path] ?? null,
    getProduct: async (id: string) => [lamp, bundle].find((item) => item.id === id) ?? null,
    getProductByHandle: async (handle: string) => (handle === "evening-set" ? bundle : null),
    getCategory: async () => lamps,
  },
  pages: {
    list: async (locale: string): Promise<PageSummary[]> => (locale === "en" ? PAGES : []),
    find: async (_locale: string, slug: string) => PAGES.find((one) => one.slug === slug) ?? null,
    moved: async (_locale: string, slug: string) =>
      slug === "article/old" ? { locale: "en", slug: "article/choose" } : null,
  },
} as unknown as Storefront;

const CONTENT = {} as ThemeContent<never>;
/** @returns What a theme receives. */
const open = () => readContext(store, { locale: "en", content: CONTENT });

describe("the pages prepared for a theme", () => {
  beforeEach(() => vi.clearAllMocks());

  it("leave a place to the modules that are on, each with what it needs", async () => {
    const show = vi.fn(({ context, productId }: { context: ThemeContext; productId: string }) =>
      context.href(`/${productId}`),
    );
    const part = (folder: string, name = "product.after") => ({ name, folder, Component: show });
    const { Slot } = await readContext(store, {
      ...{ locale: "en", content: CONTENT },
      parts: [part("gifts"), part("raffle"), part("gifts", "layout.top")],
    });
    render(<Slot name="product.after" productId="prod_1" />);
    expect(document.body.textContent).toBe("/prod_1");
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("share the store, its categories and its pages", async () => {
    const context = await open();
    expect(context.categories).toEqual([lamps]);
    expect(context.pages).toHaveLength(4);
    expect([context.href("/"), context.href("/cart")]).toEqual(["/", "/cart"]);
  });

  it("give the articles to the home page, and not the legal pages", async () => {
    const { props, metadata } = await homeView(store, await open());
    expect(metadata.description).toBe("home.description");
    expect(props.articles.map(({ slug }) => slug)).not.toContain("terms");
    expect(props.articles).toHaveLength(3);
  });

  it("give a product its bundle and what search engines read", async () => {
    const view = (await productView(store, await open(), "wooden-lamp"))!;
    expect(view.props).toMatchObject({ bundle: { id: "prod_2" }, related: [bundle] });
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

  it("list the articles in the languages that have articles", async () => {
    const context = await open();
    const view = (await articlesView(store, context))!;
    expect(view.metadata.alternates!.languages).toEqual({
      en: "/article",
      "x-default": "/article",
    });
    expect(await articlesView(store, { ...context, pages: [] })).toBeNull();
  });

  it("suggest the articles with the same tags first", async () => {
    const view = (await contentView(store, await open(), "article/choose"))!;
    expect(view.props.suggestions.map(({ slug }) => slug)).toEqual([
      "article/clean",
      "article/care",
    ]);
    expect(view.metadata.openGraph).toMatchObject({ images: ["/static/a.webp"] });
    expect(view.data).toMatchObject([{ "@type": "BlogPosting" }, { "@type": "BreadcrumbList" }]);
  });

  it("send the visitor of an old address to the new one", async () => {
    const context = await open();
    expect(await contentView(store, context, "none")).toBeNull();
    await productView(store, context, "wooden-lamp");
    await categoryView(store, context, "lamps", 2);
    expect(permanentRedirect).not.toHaveBeenCalled();
    await contentView(store, context, "article/old");
    await productView(store, context, "pine-lamp");
    await landingView(store, context, "evening-set");
    await categoryView(store, context, "lights", 2);
    expect(vi.mocked(permanentRedirect).mock.calls.flat()).toEqual([
      "/article/choose",
      "/products/wooden-lamp",
      "/categories/lamps/page/2",
    ]);
  });

  it("read an address of another language as the one of this language's page", async () => {
    // It dates from when French was the main language.
    await productView(store, await open(), "lampe-en-bois");
    expect(permanentRedirect).toHaveBeenLastCalledWith("/fr/produits/lampe-en-bois");
    // An address that names its language stays in it.
    await productView(store, { ...(await open()), locale: "fr" }, "wooden-lamp");
    expect(permanentRedirect).toHaveBeenLastCalledWith("/fr/produits/lampe-en-bois");
    expect(permanentRedirect).toHaveBeenCalledTimes(2);
  });
});

describe("the stylesheet of the storefront package", () => {
  it("only draws with the variables that themes promise", () => {
    const file = join(import.meta.dirname, "../../styles/index.css");
    const used = readFileSync(file, "utf8").matchAll(/var\((--[a-z0-9-]+)\)/g);
    const unknown = new Set([...used].map((match) => match[1]!));
    for (const token of THEME_TOKENS) unknown.delete(token);
    expect([...unknown]).toEqual([]);
  });
});

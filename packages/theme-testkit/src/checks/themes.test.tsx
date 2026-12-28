import { newSetup, themeContentProblems } from "@moduler/config";
import { sampleConfig } from "@moduler/config/testing";
import { messagesFor, StoreProvider } from "@moduler/storefront";
import { type Theme, type ThemeContent, THEME_TOKENS } from "@moduler/storefront/theme";
import {
  articlesView,
  categoryView,
  contentView,
  createStorefront,
  homeView,
  landingView,
  productView,
  readContext,
} from "@moduler/storefront/server";
import { screen, within } from "@testing-library/dom";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { clear, render } from "./render.js";

const [europe] = newSetup("sample").regions;
const config = sampleConfig({
  setup: { theme: "sample", locales: ["en", "fr"], regions: [{ ...europe!, countries: ["fr"] }] },
  settings: { "identity.name": "Sample Store" },
});
const lamps = { id: "cat_1", handle: "lamps", name: "Lamps" };
const here = (path: string) => ({ en: path, fr: path });
const product = (id: string, title: string) => ({
  id,
  handle: id,
  title,
  subtitle: "Warm light",
  description: "Made of oak.",
  thumbnail: null,
  metadata: null,
  images: [],
  categories: [lamps],
  options: [],
  variants: [
    {
      id: `variant_${id}`,
      sku: id,
      title: "One",
      manage_inventory: false,
      allow_backorder: false,
      options: [],
      calculated_price: { calculated_amount: 20, original_amount: 20, currency_code: "eur" },
    },
  ],
});
const PRODUCTS = [product("lamp", "Oak lamp"), product("set", "Evening set")];
const written = (id: string, type: string, path: string, title: string, over: object = {}) => ({
  id,
  type,
  role: null,
  tags: ["light"],
  hero: { url: "/static/a.webp", width: 30, height: 20, alt: { en: "A lit lamp" } },
  published_at: "2026-12-26T10:00:00.000Z",
  texts: [
    {
      locale: "en",
      path,
      title,
      description: `About ${title}`,
      seo: { title: null, description: null },
      version: "2026-12-26.1",
      updated_at: "2026-12-26T10:00:00.000Z",
    },
  ],
  ...over,
});

/** @param url An address of the backend. @returns Its answer. */
function answer(url: URL): object {
  const { pathname, searchParams } = url;
  const [id, handle] = [searchParams.get("id"), searchParams.get("handle")];
  if (pathname === "/store/moduler/config") return config;
  if (pathname === "/store/moduler/shop") return { texts: {}, pictures: {} };
  if (pathname === "/store/regions") {
    return { regions: [{ id: "reg_1", countries: [{ iso_2: "fr" }] }] };
  }
  if (pathname === "/store/products") {
    const products = PRODUCTS.filter(
      (item) => (!handle || item.handle === handle) && (!id || item.id === id),
    );
    return { products, count: products.length };
  }
  if (pathname === "/store/product-categories") {
    return {
      product_categories: [
        { ...lamps, description: "All lamps", parent_category: null, category_children: [] },
      ],
      count: 1,
    };
  }
  if (pathname === "/store/moduler/categories") {
    return { categories: { cat_1: { paths: here("lamps"), seo: {} } } };
  }
  if (pathname === "/store/moduler/products/paths") {
    return { paths: Object.fromEntries(PRODUCTS.map(({ id }) => [id, here(id)])) };
  }
  if (pathname.startsWith("/store/moduler/addresses/")) {
    const path = pathname.split("/").at(-1)!;
    return { found: { id: path === "lamps" ? "cat_1" : path, locale: "en" } };
  }
  if (pathname === "/store/moduler/pages") {
    return {
      pages: [
        written("p1", "ARTICLE", "choose", "Choose a lamp"),
        written("p2", "ARTICLE", "care", "Care for a lamp", { hero: null }),
        written("p3", "LEGAL", "conditions", "Terms", { role: "terms" }),
        written("p4", "PAGE", "story", "Our story"),
        written("p5", "LEGAL", "cookies", "Cookies", { role: "cookies" }),
      ],
    };
  }
  if (pathname.endsWith("/content")) return { content: "Text", media: {} };
  if (pathname.endsWith("/reviews")) return { reviews: [], count: 0, average: null };
  const part = { product_id: "lamp", title: "Oak lamp", quantity: 2 };
  return {
    safety: null,
    claims: [],
    lowest_prior_prices: {},
    offers: pathname.endsWith("/set") ? { variant_set: { tiers: [], components: [part] } } : {},
    rating: { count: 0, average: null },
    seo: null,
    paths: here(pathname.split("/").at(-1)!),
  };
}

/** The texts that a theme showed without having them. */
const unknown = new Set<string>();
afterEach(async () => {
  await clear();
  vi.unstubAllGlobals();
});

/** @param content What the theme asks for. @returns What it receives, and how to show a part of it. */
async function open(content: ThemeContent) {
  vi.stubGlobal("fetch", async (input: URL | string) =>
    // What the browser asks for: a cart that stays empty, and a stock that did not change.
    Response.json(
      String(input).startsWith("/") ? { in_stock: {} } : answer(new URL(String(input))),
    ),
  );
  const store = createStorefront({
    backendUrl: "http://backend.test",
    publishableKey: "pk_1",
    root: ".",
  });
  const messages = messagesFor("en");
  const known = { ...messages, ...content.texts.en };
  const context = await readContext(store, { locale: "en", content });
  const write = context.t;
  context.t = (key, values) => {
    if (Object.hasOwn(known, key)) return write(key, values);
    unknown.add(key);
    return key;
  };
  const publicConfig = await store.readPublicConfig();
  const show = (children: ReactNode) =>
    render(
      <StoreProvider config={publicConfig} locale="en" messages={messages} policyVersion="1">
        {children}
      </StoreProvider>,
    );
  return { store, context, show };
}

/** What the store reads of a theme before it uses it. */
interface ThemePackage {
  name?: string;
  title?: string;
  version?: string;
  peerDependencies?: Record<string, string>;
}

/** @param file A stylesheet. @returns Its text, with the files that it imports. */
function stylesOf(file: string): string {
  return readFileSync(file, "utf8").replace(/@import "(\.[^"]+)";/g, (_, path: string) =>
    stylesOf(join(dirname(file), path)),
  );
}

describe.each(inject("themes"))("the theme $name", ({ name, folder }) => {
  let theme: Theme<string>;
  beforeAll(async () => {
    unknown.clear();
    theme = (
      (await import(/* @vite-ignore */ join(folder, "index.ts"))) as { default: typeof theme }
    ).default;
  });

  it("says its name, its version and the Moduler that it works with", () => {
    const about = JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as ThemePackage;
    // The scope belongs to the themes of npm; one of the store has the name of its folder.
    expect([name, `@moduler/theme-${name}`]).toContain(about.name);
    expect(about.title).toBeTruthy();
    expect(about.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(about.peerDependencies?.["@moduler/storefront"]).toBeTruthy();
  });

  it.each(["install.ts", "remove.ts"])("has the script %s for the database", async (file) => {
    const script = (await import(/* @vite-ignore */ join(folder, file))) as { default: unknown };
    expect(script.default).toBeTypeOf("function");
  });

  it("gives a value to every variable that the storefront package draws with", () => {
    const styles = stylesOf(join(folder, "theme.css"));
    const missing = THEME_TOKENS.filter((token) => !styles.includes(`${token}:`));
    expect(missing).toEqual([]);
  });

  it("leads to the categories, the pages of the footer, the articles and what the law asks", async () => {
    const { context, show } = await open(theme.content);
    const container = await show(<theme.Layout context={context}>The page</theme.Layout>);
    expect(screen.getByRole("main").textContent).toBe("The page");
    expect(screen.getByRole("main").id).toBe("content");
    const targets = [...container.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    for (const path of [
      "/",
      "/categories/lamps",
      "/article",
      "/conditions",
      "/story",
      "/cookies",
    ]) {
      expect(targets).toContain(path);
    }
    for (const path of ["/withdrawal", "/order-status", "/privacy-request", "/account"]) {
      expect(targets).toContain(path);
    }
    expect(targets).not.toContain("/article/care");
    expect(screen.getAllByText("Sample Store").length).toBeGreaterThan(0);
  });

  it("shows the products and the articles on the home page", async () => {
    const { store, context, show } = await open(theme.content);
    const view = await homeView(store, context);
    await show(<theme.Home {...view.props} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Oak lamp" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Choose a lamp" })).toBeDefined();
  });

  it("lets the visitor buy a product and a bundle", async () => {
    const { store, context, show } = await open(theme.content);
    const view = (await productView(store, context, "lamp"))!;
    const Product = theme.productLayout(view.props.product);
    await show(<Product {...view.props} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Oak lamp");
    expect(screen.getAllByRole("button", { name: "Add to cart" }).length).toBeGreaterThan(0);
    const landing = (await landingView(store, context, "set"))!;
    await show(<theme.Landing {...landing.props} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Evening set");
  });

  it("lists the products of a category", async () => {
    const { store, context, show } = await open(theme.content);
    const view = (await categoryView(store, context, "lamps"))!;
    const Category = theme.categoryLayout(view.props.category);
    await show(<Category {...view.props} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Lamps");
    expect(screen.getByRole("link", { name: "Evening set" })).toBeDefined();
  });

  it("lists the articles, and suggests the others below one", async () => {
    const { store, context, show } = await open(theme.content);
    const articles = (await articlesView(store, context))!;
    await show(<theme.Articles {...articles.props} />);
    expect(screen.getByRole("link", { name: "Care for a lamp" })).toBeDefined();
    const view = (await contentView(store, context, "article/choose"))!;
    await show(<theme.Content {...view.props}>The article</theme.Content>);
    const article = screen.getByRole("article");
    expect(within(article).getByRole("heading", { level: 1 }).textContent).toBe("Choose a lamp");
    expect(within(article).getByRole("img", { name: "A lit lamp" })).toBeDefined();
    expect(article.textContent).toContain("The article");
    expect(screen.getByRole("link", { name: "Care for a lamp" })).toBeDefined();
  });

  it("suggests a product after an order", async () => {
    const { store, context, show } = await open(theme.content);
    const { products } = await store.catalog.listProducts("en", { limit: 1 });
    await show(<theme.AfterPurchase context={context} products={products} />);
    expect(screen.getByRole("link", { name: "Oak lamp" })).toBeDefined();
  });

  it("has its texts in every language that it has", () => {
    expect(themeContentProblems(theme.content)).toEqual([]);
  });

  // Last, because it is about the texts that the parts above showed.
  it("only shows texts that it asks the store for", () => {
    expect([...unknown]).toEqual([]);
  });
});

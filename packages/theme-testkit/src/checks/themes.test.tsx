import {
  publicSettings,
  readSettings,
  defineStoreConfig,
  type StoreSettings,
} from "@modulerjs/config";
import {
  StoreProvider,
  createMessages,
  type Translate,
  translator,
} from "@modulerjs/storefront-kit";
import { type Theme, type ThemeContext, THEME_TOKENS } from "@modulerjs/storefront-kit/theme";
import {
  blogView,
  categoryView,
  contentView,
  createStorefront,
  homeView,
  landingView,
  productView,
  readContext,
} from "@modulerjs/storefront-kit/server";
import { screen, within } from "@testing-library/dom";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from "vitest";
import { clear, render } from "./render.js";

const config = defineStoreConfig(
  {
    id: "sample",
    theme: "sample",
    defaultLocale: "en",
    locales: ["en", "fr"],
    defaultRegion: "eu",
    regions: [
      {
        id: "eu",
        name: "Europe",
        currency: "eur",
        countries: ["fr"],
        defaultLocale: "en",
        vatRates: { fr: 20 },
      },
    ],
  },
  [],
  {},
);
const { settings } = readSettings({ "identity.name": "Sample Store" });
const lamps = { id: "cat_1", handle: "lamps", name: "Lamps" };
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
  const handle = searchParams.get("handle");
  if (pathname === "/store/moduler/settings") return publicSettings(settings as StoreSettings);
  if (pathname === "/store/regions") {
    return { regions: [{ id: "reg_1", countries: [{ iso_2: "fr" }] }] };
  }
  if (pathname === "/store/products") {
    const products = PRODUCTS.filter((item) => !handle || item.handle === handle);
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
  if (pathname === "/store/moduler/seo/categories") return { seo: {} };
  if (pathname === "/store/moduler/pages") {
    return {
      pages: [
        written("p1", "BLOG", "blog/choose", "Choose a lamp"),
        written("p2", "BLOG", "blog/care", "Care for a lamp", { hero: null }),
        written("p3", "LEGAL", "conditions", "Terms", { role: "terms" }),
        written("p4", "PAGE", "story", "Our story"),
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
  };
}

/** The texts of the store that the themes asked for. */
const asked = new Set<string>();
let directory: string;
beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), "theme-"));
  mkdirSync(join(directory, "en"));
  writeFileSync(
    join(directory, "en/cookies.mdx"),
    "---\ntitle: Cookies\ndescription: a\nversion: 1\nfooter: true\n---\n",
  );
});
afterAll(() => rmSync(directory, { recursive: true }));
afterEach(async () => {
  await clear();
  vi.unstubAllGlobals();
});

/** @returns The storefront, what a theme receives, and how to show a part of it. */
async function open() {
  vi.stubGlobal("fetch", async (input: URL | string) =>
    // What the browser asks for: a cart that stays empty, and a stock that did not change.
    Response.json(
      String(input).startsWith("/") ? { in_stock: {} } : answer(new URL(String(input))),
    ),
  );
  const store = createStorefront({
    config,
    backendUrl: "http://backend.test",
    publishableKey: "pk_1",
    contentDirectory: directory,
  });
  const messages = createMessages("en");
  // A text of the store is shown by its key.
  const write = translator(messages, "en") as Translate<string>;
  const t: Translate<string> = (key, values) => {
    if (key in messages) return write(key, values);
    asked.add(key);
    return key;
  };
  const context = (await readContext(store, {
    locale: "en",
    t,
    paymentMethods: ["Visa"],
  })) as ThemeContext<string>;
  const publicConfig = await store.readPublicConfig();
  const show = (children: ReactNode) =>
    render(
      <StoreProvider config={publicConfig} locale="en" messages={messages} policyVersion="1">
        {children}
      </StoreProvider>,
    );
  return { store, context, show };
}

/** @param file A stylesheet. @returns Its text, with the files that it imports. */
function stylesOf(file: string): string {
  return readFileSync(file, "utf8").replace(/@import "(\.[^"]+)";/g, (_, path: string) =>
    stylesOf(join(dirname(file), path)),
  );
}

describe.each(inject("themes"))("the theme $name", ({ folder }) => {
  let theme: Theme<string>;
  beforeAll(async () => {
    asked.clear();
    theme = (
      (await import(/* @vite-ignore */ join(folder, "index.ts"))) as { default: typeof theme }
    ).default;
  });

  it("gives a value to every variable that the kit draws with", () => {
    const styles = stylesOf(join(folder, "theme.css"));
    const missing = THEME_TOKENS.filter((token) => !styles.includes(`${token}:`));
    expect(missing).toEqual([]);
  });

  it("leads to the categories, the pages of the footer, the blog and what the law asks", async () => {
    const { context, show } = await open();
    const container = await show(<theme.Layout context={context}>The page</theme.Layout>);
    expect(screen.getByRole("main").textContent).toBe("The page");
    expect(screen.getByRole("main").id).toBe("content");
    const targets = [...container.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    for (const path of ["", "/categories/lamps", "/blog", "/conditions", "/story", "/cookies"]) {
      expect(targets).toContain(`/en${path}`);
    }
    for (const path of ["/withdrawal", "/order-status", "/privacy-request", "/account"]) {
      expect(targets).toContain(`/en${path}`);
    }
    expect(targets).not.toContain("/en/blog/care");
    expect(screen.getAllByText("Sample Store").length).toBeGreaterThan(0);
  });

  it("shows the products and the articles on the home page", async () => {
    const { store, context, show } = await open();
    const view = await homeView(store, context, { title: "Home", description: "" });
    await show(<theme.Home {...view.props} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Oak lamp" })).toBeDefined();
    expect(screen.getByRole("link", { name: "Choose a lamp" })).toBeDefined();
  });

  it("lets the visitor buy a product and a bundle", async () => {
    const { store, context, show } = await open();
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
    const { store, context, show } = await open();
    const view = (await categoryView(store, context, "lamps"))!;
    const Category = theme.categoryLayout(view.props.category);
    await show(<Category {...view.props} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Lamps");
    expect(screen.getByRole("link", { name: "Evening set" })).toBeDefined();
  });

  it("lists the articles, and suggests the others below one", async () => {
    const { store, context, show } = await open();
    const blog = (await blogView(store, context, { title: "Blog" }))!;
    await show(<theme.Blog {...blog.props} />);
    expect(screen.getByRole("link", { name: "Care for a lamp" })).toBeDefined();
    const view = (await contentView(store, context, "blog/choose"))!;
    await show(<theme.Content {...view.props}>The article</theme.Content>);
    const article = screen.getByRole("article");
    expect(within(article).getByRole("heading", { level: 1 }).textContent).toBe("Choose a lamp");
    expect(within(article).getByRole("img", { name: "A lit lamp" })).toBeDefined();
    expect(article.textContent).toContain("The article");
    expect(screen.getByRole("link", { name: "Care for a lamp" })).toBeDefined();
  });

  it("suggests a product after an order", async () => {
    const { store, context, show } = await open();
    const { products } = await store.catalog.listProducts("en", { limit: 1 });
    await show(<theme.AfterPurchase context={context} products={products} />);
    expect(screen.getByRole("link", { name: "Oak lamp" })).toBeDefined();
  });

  // Last, because it is about the texts that the parts above showed.
  it("only shows texts that the store has", async () => {
    const file = inject("messages");
    const { storeMessages } = (file ? await import(/* @vite-ignore */ file) : {}) as {
      storeMessages?: (locale: string) => object;
    };
    const known = storeMessages?.("en") ?? {};
    expect([...asked].filter((key) => !(key in known))).toEqual([]);
  });
});

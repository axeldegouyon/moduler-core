import { render, screen } from "@testing-library/react";
import { MDXRemote } from "next-mdx-remote/rsc";
import { cloneElement, isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { product, Store, storeConfig } from "../testing/fixtures.js";
import { PageContent } from "./page-content.js";
import { type Page, PageLibrary } from "./page-library.js";

const text = (locale: string, path: string, title: string) => ({
  locale,
  path,
  title,
  description: "",
  seo: { title: null, description: null },
  version: "2026-12-26.2",
  updated_at: "2026-12-26T10:00:00.000Z",
});
const picture = { url: "https://x.test/a.webp", width: 10, height: 5, alt: { fr: "Une lampe" } };
const WRITTEN = [
  {
    id: "page_terms",
    type: "LEGAL",
    role: "cookies",
    tags: [],
    hero: null,
    published_at: "2026-12-26T10:00:00.000Z",
    texts: [text("fr", "politique-cookies", "Politique")],
  },
  {
    id: "page_article",
    type: "ARTICLE",
    role: null,
    tags: ["light"],
    hero: picture,
    published_at: "2026-12-26T10:00:00.000Z",
    texts: [text("en", "lamp", "Lamp"), text("fr", "lampe", "Lampe")],
  },
];

/** What the backend knows of the addresses, whatever the language that is asked. */
const ADDRESSES: Record<string, object> = {
  lampe: { id: "page_article", locale: "fr" },
  "old-lamp": { id: "page_article", locale: "en" },
  "politique-cookies": { id: "page_terms", locale: "fr" },
};

/** @returns The pages of a store with these pages of the admin. */
function library(pages: object[] = WRITTEN) {
  const call = vi.fn(async (path: string, _request?: object) => {
    if (path === "/store/moduler/pages") return { pages };
    if (path.includes("/addresses/")) {
      return { found: ADDRESSES[path.split("/").at(-1)!] ?? null };
    }
    return { content: "Bonjour", media: { m1: picture } };
  });
  return {
    call,
    pages: new PageLibrary(
      { call: call as never },
      { read: async () => ({ locales: ["en", "fr", "fr-BE"], defaultLocale: "en" }) as never },
    ),
  };
}

describe("PageLibrary", () => {
  it("lists the pages of a language, and knows what the store uses each one for", async () => {
    const { pages } = library();
    const slugs = async (locale: string) => (await pages.list(locale)).map(({ slug }) => slug);
    expect(await slugs("fr")).toEqual(["politique-cookies", "article/lampe"]);
    expect(await slugs("en")).toEqual(["article/lamp"]);
    expect(await pages.pathOf("fr", "cookies")).toBe("/politique-cookies");
    expect(await pages.policyVersion("fr")).toBe("2026-12-26.2");
  });

  it("leads nowhere while a page is not published", async () => {
    const { pages } = library();
    expect(await pages.pathOf("en", "cookies")).toBeNull();
    expect(await pages.policyVersion("en")).toBe("none");
  });

  it("gives a country the page of its language, with its pictures described", async () => {
    const { pages, call } = library();
    const page = await pages.find("fr-BE", "article/lampe");
    expect(page).toMatchObject({
      locale: "fr-BE",
      kind: "article",
      footer: false,
      source: "Bonjour",
      hero: { alt: "Une lampe" },
      media: { m1: { alt: "Une lampe" } },
      paths: { en: "article/lamp", fr: "article/lampe", "fr-BE": "article/lampe" },
    });
    expect(call).toHaveBeenLastCalledWith("/store/moduler/pages/page_article/content", {
      query: { locale: "fr-BE" },
      cacheTags: ["pages"],
    });
    expect(await pages.find("en", "none")).toBeNull();
  });

  it("finds a page from an old address, whatever its type was, or the name of its role", async () => {
    const { pages, call } = library();
    const moved = async (locale: string, slug: string) => {
      const page = await pages.moved(locale, slug);
      return page && `${page.locale} ${page.slug}`;
    };
    expect(await moved("fr", "article/old-lamp")).toBe("fr article/lampe");
    expect(await moved("en", "old-lamp")).toBe("en article/lamp");
    expect(await moved("fr", "cookies")).toBe("fr politique-cookies");
    expect(await moved("en", "none")).toBeNull();
    call.mockClear();
    expect(await moved("en", "a/b")).toBeNull();
    expect(call).not.toHaveBeenCalled();
  });

  it("reads an address without a language in the one that was the main language", async () => {
    const { pages } = library();
    expect(await pages.moved("en", "article/lampe")).toMatchObject({ locale: "fr" });
    expect(await pages.moved("en", "politique-cookies")).toMatchObject({ locale: "fr" });
  });
});

/** @param node Something to show. @returns It once its server components have answered. */
async function resolved(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolved));
  if (!isValidElement<{ children?: ReactNode }>(node)) return node;
  const isOnServer = [PageContent, MDXRemote].includes(node.type as never);
  const isAsync = typeof node.type === "function" && node.type.constructor.name === "AsyncFunction";
  if (isOnServer || isAsync) {
    return resolved(await (node.type as (props: unknown) => Promise<ReactNode>)(node.props));
  }
  if (typeof node.type === "function" && node.type.name === "WrittenContent") {
    return resolved((node.type as (props: unknown) => ReactNode)(node.props));
  }
  return node.props.children === undefined
    ? node
    : cloneElement(node, {}, await resolved(node.props.children));
}

describe("a page written in the admin", () => {
  const show = async (source: string, over: Partial<Page> = {}) => {
    const page = {
      locale: "fr",
      role: null,
      source,
      media: { m1: { ...picture, alt: "Une lampe" } },
      ...over,
    } as Page;
    const catalog = {
      listCategories: async () => [{ id: "cat_1", handle: "lamps" }],
      listProducts: async () => ({ products: [product], count: 1 }),
    };
    return render(
      <Store>
        {await resolved(
          <PageContent page={page} catalog={catalog as never} config={storeConfig()} />,
        )}
      </Store>,
    );
  };

  it("runs nothing that its text contains", async () => {
    const { container } = await show(
      [
        "# Title",
        '<script>alert(1)</script><img src=x onerror="alert(1)">',
        "[bad](javascript:alert(1)) [other](//evil.test) [data](data:text/html,x)",
        "{process.env.SECRET} <Setting name='x' />",
        "import fs from 'fs'",
        "![tracker](https://evil.test/pixel.png)",
      ].join("\n\n"),
    );
    expect(container.querySelector("script, img, h1")).toBeNull();
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Title");
    const targets = [...container.querySelectorAll("a")].map((link) => link.getAttribute("href"));
    expect(targets).toEqual(["#", "#", "#"]);
    expect(container.textContent).toContain("{process.env.SECRET}");
  });

  it("shows the settings, the pictures of the library, tables and links of its language", async () => {
    const { container } = await show(
      "{{returns.windowDays}} jours, {{economics.marginFloorPercent}}. [CGV](/terms) " +
        "[Lampe](/products/lampe) [Lamp](/en/products/lamp)\n\n" +
        "![](media:m1) ![Autre](media:m1) ![](media:none)\n\n| a | b |\n|---|---|\n| 1 | 2 |",
    );
    expect(container.textContent).toContain(`${storeConfig().returns.windowDays} jours, –.`);
    const target = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
    expect([target("CGV"), target("Lampe")]).toEqual(["/fr/terms", "/fr/produits/lampe"]);
    // It names its language.
    expect(target("Lamp")).toBe("/en/products/lamp");
    expect([...container.querySelectorAll("img")].map((image) => image.alt)).toEqual([
      "Une lampe",
      "Autre",
    ]);
    expect(container.querySelectorAll("td")).toHaveLength(2);
  });

  it("adds the form to the contact page", async () => {
    const { container } = await show("Write to us", { role: "contact" });
    expect(container.querySelector("form")).not.toBeNull();
  });

  it("shows the products of a category between two texts, and none of one that is gone", async () => {
    const { container } = await show("Before\n\n{{products:lamps}}\n\nAfter\n\n{{products:gone}}");
    expect(screen.getAllByRole("link", { name: new RegExp(product.title) })).toHaveLength(1);
    expect(container.textContent).toMatch(/Before.*After$/s);
  });
});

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
    id: "page_blog",
    type: "BLOG",
    role: null,
    tags: ["light"],
    hero: picture,
    published_at: "2026-12-26T10:00:00.000Z",
    texts: [text("en", "blog/lamp", "Lamp"), text("fr", "blog/lampe", "Lampe")],
  },
];

/** @returns The pages of a store with these files and pages of the admin. */
function library(pages: object[] = WRITTEN) {
  const call = vi.fn(async (path: string, _request?: object) =>
    path === "/store/moduler/pages" ? { pages } : { content: "Bonjour", media: { m1: picture } },
  );
  return {
    call,
    pages: new PageLibrary(
      { call: call as never },
      { read: async () => ({ locales: ["en", "fr", "fr-BE"] }) as never },
    ),
  };
}

describe("PageLibrary", () => {
  it("lists the pages of a language, and knows what the store uses each one for", async () => {
    const { pages } = library();
    const slugs = async (locale: string) => (await pages.list(locale)).map(({ slug }) => slug);
    expect(await slugs("fr")).toEqual(["politique-cookies", "blog/lampe"]);
    expect(await slugs("en")).toEqual(["blog/lamp"]);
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
    const page = await pages.find("fr-BE", "blog/lampe");
    expect(page).toMatchObject({
      locale: "fr-BE",
      kind: "blog",
      footer: false,
      source: "Bonjour",
      hero: { alt: "Une lampe" },
      media: { m1: { alt: "Une lampe" } },
      paths: { en: "blog/lamp", fr: "blog/lampe", "fr-BE": "blog/lampe" },
    });
    expect(call).toHaveBeenLastCalledWith("/store/moduler/pages/page_blog/content", {
      query: { locale: "fr-BE" },
      cacheTags: ["pages"],
    });
    expect(await pages.find("en", "none")).toBeNull();
  });

  it("finds a page from its address in another language, or from the name of its role", async () => {
    const { pages } = library();
    expect(await pages.moved("fr", "blog/lamp")).toBe("blog/lampe");
    expect(await pages.moved("fr", "cookies")).toBe("politique-cookies");
    expect(await pages.moved("en", "politique-cookies")).toBeNull();
    expect(await pages.moved("en", "none")).toBeNull();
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
      getCategory: async (handle: string) => (handle === "lamps" ? { id: "cat_1" } : null),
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
      "{{returns.windowDays}} jours, {{economics.marginFloorPercent}}. [CGV](/terms)\n\n" +
        "![](media:m1) ![Autre](media:m1) ![](media:none)\n\n| a | b |\n|---|---|\n| 1 | 2 |",
    );
    expect(container.textContent).toContain(`${storeConfig().returns.windowDays} jours, –.`);
    expect(screen.getByRole("link", { name: "CGV" }).getAttribute("href")).toBe("/fr/terms");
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

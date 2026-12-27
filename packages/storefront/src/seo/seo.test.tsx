import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { product, storeConfig } from "../testing/fixtures.js";
import {
  breadcrumbsData,
  buildRobots,
  buildSitemap,
  JsonLd,
  pageMetadata,
  productData,
} from "./seo.js";

const config = storeConfig();

describe("pageMetadata", () => {
  it("names the canonical address and the other languages", () => {
    const { alternates } = pageMetadata(config, { locale: "fr", path: "/terms", title: "CGV" });
    expect(alternates).toEqual({
      canonical: "/fr/terms",
      languages: {
        en: "/en/terms",
        fr: "/fr/terms",
        "fr-BE": "/fr-BE/terms",
        "x-default": "/en/terms",
      },
    });
  });

  it("prefers what the store wrote for search engines, and each language's own address", () => {
    const metadata = pageMetadata(config, {
      locale: "fr",
      path: "/blog/lampe",
      paths: { fr: "/blog/lampe", "fr-BE": "/blog/lampe" },
      title: "Choisir une lampe",
      description: "En bref",
      seo: { title: "Bien choisir sa lampe", description: null },
    });
    expect(metadata.title).toEqual({ absolute: "Bien choisir sa lampe" });
    expect(metadata.description).toBe("En bref");
    expect(metadata.openGraph).toMatchObject({ title: "Bien choisir sa lampe" });
    expect(metadata.alternates!.languages).toEqual({
      fr: "/fr/blog/lampe",
      "fr-BE": "/fr-BE/blog/lampe",
    });
  });

  it("keeps a private page out of search engines", () => {
    const page = { locale: "en", path: "/account", title: "Account", isPrivate: true };
    expect(pageMetadata(config, page).robots).toEqual({ index: false, follow: false });
  });
});

describe("buildSitemap", () => {
  it("lists each page in every language it exists in", async () => {
    const sitemap = await buildSitemap({
      config,
      catalog: {
        listCategories: async () => [{ handle: "lamps" }] as never,
        listHandles: async () => [{ handle: "lamp", updatedAt: "2026-01-01" }],
      },
      pages: {
        list: async (locale) =>
          [
            ...(locale === "en" ? [{ id: "page_2", kind: "blog", paths: { en: "blog/a" } }] : []),
            { id: "page_1", kind: "page", paths: { en: "story", fr: "histoire" } },
          ] as never,
      },
    });
    expect(sitemap).toHaveLength(13);
    const at = (path: string) => sitemap.find(({ url }) => url === `http://localhost:3000${path}`);
    expect(at("/en/blog/a")!.alternates).toEqual({
      languages: { en: "http://localhost:3000/en/blog/a" },
    });
    expect(at("/fr/histoire")!.alternates!.languages).toEqual({
      en: "http://localhost:3000/en/story",
      fr: "http://localhost:3000/fr/histoire",
    });
    expect(at("/en/blog")).toBeDefined();
    expect(at("/fr/blog")).toBeUndefined();
    expect(sitemap[6]).toMatchObject({
      url: "http://localhost:3000/en/products/lamp",
      lastModified: "2026-01-01",
    });
  });
});

describe("structured data", () => {
  it("describes the price, stock and rating of a product", () => {
    expect(productData(config, product, "en")).toMatchObject({
      aggregateRating: { ratingValue: 4.6, reviewCount: 12 },
      offers: [
        { price: "20.00", priceCurrency: "EUR", availability: "https://schema.org/InStock" },
        { price: "30.00", availability: "https://schema.org/OutOfStock" },
      ],
    });
  });

  it("claims no rating without a review", () => {
    const data = productData(config, { ...product, rating: { count: 0, average: null } }, "en");
    expect(data).not.toHaveProperty("aggregateRating");
  });

  it("numbers the breadcrumbs", () => {
    const items = [
      { name: "Home", path: "/" },
      { name: "Lamps", path: "/categories/lamps" },
    ];
    expect(breadcrumbsData(config, "en", items)).toMatchObject({
      itemListElement: [
        { position: 1, item: "http://localhost:3000/en" },
        { position: 2, item: "http://localhost:3000/en/categories/lamps" },
      ],
    });
  });

  it("cannot be closed by a text of the catalog", () => {
    const { container } = render(
      <JsonLd data={{ name: "</script><img src=x onerror=alert(1)>" }} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).toContain("\\u003c/script>");
  });
});

describe("robots", () => {
  it("closes the pages about one visitor", () => {
    expect(buildRobots(config).rules).toMatchObject({
      disallow: expect.arrayContaining(["/api/", "/*/checkout$"]),
    });
  });
});

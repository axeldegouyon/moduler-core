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
        en: "/terms",
        fr: "/fr/terms",
        "fr-BE": "/fr-BE/terms",
        "x-default": "/terms",
      },
    });
  });

  it("prefers what the store wrote for search engines, and each language's own address", () => {
    const metadata = pageMetadata(config, {
      locale: "fr",
      path: "/article/lampe",
      paths: { fr: "/article/lampe", "fr-BE": "/article/lampe" },
      title: "Choisir une lampe",
      description: "En bref",
      seo: { title: "Bien choisir sa lampe", description: null },
    });
    expect(metadata.title).toEqual({ absolute: "Bien choisir sa lampe" });
    expect(metadata.description).toBe("En bref");
    expect(metadata.openGraph).toMatchObject({ title: "Bien choisir sa lampe" });
    expect(metadata.alternates!.languages).toEqual({
      fr: "/fr/article/lampe",
      "fr-BE": "/fr-BE/article/lampe",
    });
  });

  it("keeps a private page out of search engines", () => {
    const page = { locale: "en", path: "/account", title: "Account", isPrivate: true };
    const hidden = { index: false, follow: false };
    expect(pageMetadata(config, page)).toMatchObject({ robots: hidden });
    expect(pageMetadata(config, page).alternates).toBeUndefined();
    // Its links to the other languages still need its addresses.
    const paths = { en: "/bundles/set", fr: "/bundles/lot" };
    expect(pageMetadata(config, { ...page, paths })).toMatchObject({
      robots: hidden,
      alternates: { languages: { en: "/bundles/set", fr: "/fr/bundles/lot" } },
    });
  });
});

describe("buildSitemap", () => {
  it("lists each page in every language it exists in", async () => {
    const sitemap = await buildSitemap({
      config,
      catalog: {
        listCategories: async () =>
          [{ paths: { en: "lamps", fr: "lampes", "fr-BE": "lampes" } }] as never,
        listAddresses: async () => [
          { paths: { en: "lamp", fr: "lampe", "fr-BE": "lampe" }, updatedAt: "2026-01-01" },
        ],
      },
      pages: {
        list: async (locale) =>
          [
            ...(locale === "en"
              ? [{ id: "page_2", kind: "article", paths: { en: "article/a" } }]
              : []),
            { id: "page_1", kind: "page", paths: { en: "story", fr: "histoire" } },
          ] as never,
      },
    });
    expect(sitemap).toHaveLength(13);
    const at = (path: string) => sitemap.find(({ url }) => url === `http://localhost:3000${path}`);
    expect(at("/article/a")!.alternates).toEqual({
      languages: { en: "http://localhost:3000/article/a" },
    });
    expect(at("/fr/histoire")!.alternates!.languages).toEqual({
      en: "http://localhost:3000/story",
      fr: "http://localhost:3000/fr/histoire",
    });
    expect(at("/article")).toBeDefined();
    expect(at("/fr/article")).toBeUndefined();
    expect(at("/")).toBeDefined();
    expect(at("/fr/categories/lampes")).toBeDefined();
    expect(at("/fr/produits/lampe")).toMatchObject({
      lastModified: "2026-01-01",
      alternates: { languages: { en: "http://localhost:3000/products/lamp" } },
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
        { position: 1, item: "http://localhost:3000/" },
        { position: 2, item: "http://localhost:3000/categories/lamps" },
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
      disallow: expect.arrayContaining(["/api/", "/checkout$", "/*/checkout$"]),
    });
  });
});

import { decimalsOf, type StorefrontConfig, storeUrl } from "@moduler/config";
import { publicPath } from "@moduler/languages/addresses";
import type { Metadata, MetadataRoute } from "next";
import type { Catalog } from "../data/catalog.js";
import type { Product, Seo } from "@moduler/config/shop";
import { ARTICLES, isArticle, type Page, type PageLibrary } from "../pages/page-library.js";

/** Pages about one visitor, which search engines must not list. */
const PRIVATE_PATHS = [
  "account",
  "affiliates",
  "cart",
  "checkout",
  "order-confirmed",
  "order-status",
  "privacy-request",
  "review",
  "subscription",
  "withdrawal",
];

/**
 * Describe a page for search engines, with its versions in the other languages.
 *
 * @param config The store config.
 * @param page Its locale, its path as the code writes it, and what it is about.
 * @returns Next's metadata.
 */
export function pageMetadata(
  config: StorefrontConfig,
  page: {
    locale: string;
    path: string;
    title: string;
    description?: string;
    /** What the store wrote for search engines, shown as it is. */
    seo?: Seo | null;
    image?: string | null;
    /** Its path in each locale that has it; the same one in all of them by default. */
    paths?: Readonly<Record<string, string>>;
    isPrivate?: boolean;
  },
): Metadata {
  const { locale, image, isPrivate, seo } = page;
  const title = seo?.title ?? page.title;
  const description = seo?.description ?? page.description;
  const paths = page.paths ?? Object.fromEntries(config.locales.map((other) => [other, page.path]));
  const url = publicPath(config, locale, page.path);
  const languages = Object.fromEntries(
    Object.entries(paths).map(([other, path]) => [other, publicPath(config, other, path)]),
  );
  const main = languages[config.defaultLocale];
  return {
    metadataBase: new URL(storeUrl(config)),
    // The name of the store follows the title of a page, but not one written for search engines.
    title: seo?.title ? { absolute: title } : title,
    ...(description && { description }),
    ...(isPrivate
      ? {
          robots: { index: false, follow: false },
          // For the links to the other languages, when the page has another address there.
          ...(page.paths && { alternates: { languages } }),
        }
      : {
          alternates: {
            canonical: url,
            languages: { ...languages, ...(main && { "x-default": main }) },
          },
          openGraph: {
            title,
            description,
            url,
            siteName: config.identity.name,
            locale: locale.replace("-", "_"),
            type: "website" as const,
            ...(image && { images: [image] }),
          },
        }),
  };
}

interface SitemapEntry {
  /** The path as the code writes it, in each locale that has the page. */
  paths: Readonly<Record<string, string>>;
  updatedAt?: string | null;
}

/**
 * List every public page: home, categories, products and content.
 *
 * @param options The store config, the catalog and the content.
 * @returns The sitemap, with the language versions of each page.
 */
export async function buildSitemap(options: {
  config: StorefrontConfig;
  catalog: Pick<Catalog, "listCategories" | "listAddresses">;
  pages: Pick<PageLibrary, "list">;
}): Promise<MetadataRoute.Sitemap> {
  const { config, catalog, pages } = options;
  const base = storeUrl(config);
  const [categories, products] = await Promise.all([
    catalog.listCategories(config.defaultLocale),
    catalog.listAddresses(),
  ]);
  const everywhere = (pathIn: (locale: string) => string) =>
    Object.fromEntries(config.locales.map((locale) => [locale, pathIn(locale)]));
  const lists = await Promise.all(config.locales.map((locale) => pages.list(locale)));
  const content = new Map<string, SitemapEntry>();
  for (const { id, paths, updatedAt } of lists.flat()) {
    content.set(id, {
      paths: Object.fromEntries(
        Object.entries(paths).map(([locale, path]) => [locale, `/${path}`]),
      ),
      updatedAt,
    });
  }
  const articles = Object.fromEntries(
    config.locales.flatMap((locale, index) =>
      lists[index]!.some(isArticle) ? [[locale, ARTICLES]] : [],
    ),
  );
  const entries: SitemapEntry[] = [
    { paths: everywhere(() => "/") },
    ...categories.map(({ paths }) => ({
      paths: everywhere((locale) => `/categories/${paths[locale]}`),
    })),
    ...products.map(({ paths, updatedAt }) => ({
      paths: everywhere((locale) => `/products/${paths[locale]}`),
      updatedAt,
    })),
    { paths: articles },
    ...content.values(),
  ];
  return entries.flatMap(({ paths, updatedAt }) => {
    const languages = Object.fromEntries(
      Object.entries(paths).map(([locale, path]) => [
        locale,
        `${base}${publicPath(config, locale, path)}`,
      ]),
    );
    return Object.values(languages).map((url) => ({
      url,
      ...(updatedAt && { lastModified: updatedAt }),
      alternates: { languages },
    }));
  });
}

/** @param config The store config. @returns What search engines may read. */
export function buildRobots(config: StorefrontConfig): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", ...PRIVATE_PATHS.flatMap((path) => [`/${path}$`, `/*/${path}$`])],
    },
    sitemap: `${storeUrl(config)}/sitemap.xml`,
  };
}

/**
 * Describe a product with schema.org.
 *
 * @param config The store config.
 * @param product The product.
 * @param locale The page's locale.
 * @returns The data of a `JsonLd`.
 */
export function productData(config: StorefrontConfig, product: Product, locale: string): object {
  const url = `${storeUrl(config)}${publicPath(config, locale, `/products/${product.path}`)}`;
  const { count, average } = product.rating;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    ...(product.description && { description: product.description }),
    ...(product.images.length > 0 && { image: product.images }),
    url,
    brand: { "@type": "Brand", name: config.identity.name },
    ...(average && {
      aggregateRating: { "@type": "AggregateRating", ratingValue: average, reviewCount: count },
    }),
    offers: product.variants.flatMap((variant) =>
      variant.price
        ? [
            {
              "@type": "Offer",
              ...(variant.sku && { sku: variant.sku }),
              name: variant.title,
              url,
              price: variant.price.amount.toFixed(decimalsOf(variant.price.currency)),
              priceCurrency: variant.price.currency.toUpperCase(),
              availability: `https://schema.org/${variant.inStock ? "InStock" : "OutOfStock"}`,
            },
          ]
        : [],
    ),
  };
}

/**
 * Describe an article with schema.org.
 *
 * @param config The store config.
 * @param page The article.
 * @returns The data of a `JsonLd`.
 */
export function articleData(config: StorefrontConfig, page: Page): object {
  const { title, description, hero, publishedAt, updatedAt, locale, slug } = page;
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: title,
    ...(description && { description }),
    ...(hero && { image: hero.url }),
    datePublished: publishedAt,
    dateModified: updatedAt,
    inLanguage: locale,
    url: `${storeUrl(config)}${publicPath(config, locale, `/${slug}`)}`,
    author: { "@type": "Organization", name: config.identity.name },
  };
}

/**
 * Describe where a page is with schema.org.
 *
 * @param config The store config.
 * @param locale The page's locale.
 * @param items From the home page to the page itself.
 * @returns The data of a `JsonLd`.
 */
export function breadcrumbsData(
  config: StorefrontConfig,
  locale: string,
  items: readonly { name: string; path: string }[],
): object {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(({ name, path }, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name,
      item: `${storeUrl(config)}${publicPath(config, locale, path)}`,
    })),
  };
}

/** Structured data for search engines. */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      // Escaped, so that no text of the catalog can close the element.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}

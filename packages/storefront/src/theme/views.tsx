import { paymentMethodsOf } from "../data/public-config.js";
import { hasFeature, type RequiredText, type ThemeContent } from "@moduler/contracts";
import { publicPath } from "@moduler/contracts/browser";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import type { ReactNode } from "react";
import type { Storefront } from "../server.js";
import type { Located } from "../data/catalog.js";
import { ARTICLES, isArticle, type PageSummary, shownIn } from "../pages/page-library.js";
import { PageContent } from "../pages/page-content.js";
import { pageSlot } from "../slots/page-slots.js";
import type { SlotPart } from "../slots/slots.js";
import { articleData, breadcrumbsData, pageMetadata, productData } from "../seo/seo.js";
import type {
  ArticlesProps,
  CategoryProps,
  ContentProps,
  HomeProps,
  LandingProps,
  ProductProps,
  ThemeContext,
} from "./contract.js";

const HOME_PRODUCTS = 8;
const CATEGORY_PRODUCTS = 24;
const SUGGESTIONS = 3;

type Store = Pick<Storefront, "catalog" | "pages" | "readConfig" | "readShop">;

/** What a page of the app needs: what to give to the theme, and what to give to search engines. */
export interface View<Props> {
  /** The props of the theme's component. */
  props: Props;
  /** The answer of Next's `generateMetadata`. */
  metadata: Metadata;
  /** What the page is about, with schema.org. Show each one with `JsonLd`. */
  data: object[];
}

/**
 * Read what every part of a theme receives.
 *
 * @param store The storefront.
 * @param page The language of the page, what the theme asks for, and what the modules show in it.
 * @returns The context.
 */
export async function readContext<Key extends string>(
  store: Store,
  page: { locale: string; content: ThemeContent<Key>; parts?: readonly SlotPart[] },
): Promise<ThemeContext<Key>> {
  const { locale, content, parts = [] } = page;
  const [shop, config, categories, pages] = await Promise.all([
    store.readShop(locale, content),
    store.readConfig(),
    store.catalog.listCategories(locale),
    store.pages.list(locale),
  ]);
  const isOn = (folder: string) => hasFeature(config, folder);
  const context: ThemeContext<Key> = {
    ...shop,
    locale,
    paymentMethods: paymentMethodsOf(config),
    config,
    categories,
    pages,
    href: (path) => publicPath(config, locale, path),
    // The parts of the modules read their own texts, which the type of a theme does not know.
    Slot: pageSlot(parts, isOn, () => context as unknown as ThemeContext),
    readModule: store.catalog.readModule,
  };
  return context;
}

/**
 * Prepare the home page.
 *
 * @param store The storefront.
 * @param context What the theme receives.
 * @returns The page.
 */
export async function homeView<Key extends string>(
  store: Store,
  context: ThemeContext<Key>,
): Promise<View<HomeProps<Key>>> {
  const { locale, config, pages } = context;
  const { title, description } = searchTexts(context, "home");
  const { products } = await store.catalog.listProducts(locale, { limit: HOME_PRODUCTS });
  return {
    props: { context, products, articles: pages.filter(isArticle) },
    metadata: pageMetadata(config, { locale, path: "/", title, description }),
    data: [],
  };
}

/**
 * Prepare the page of a product. A visitor who used an old address is sent to the new one.
 *
 * @param store The storefront.
 * @param context What the theme receives.
 * @param path The last part of the address.
 * @returns The page, or null when there is no such product.
 */
export async function productView<Key extends string>(
  store: Store,
  context: ThemeContext<Key>,
  path: string,
): Promise<View<ProductProps<Key>> | null> {
  const { locale, config } = context;
  const { catalog } = store;
  const found = await catalog.locate("products", path, locale);
  const product = found && (await catalog.getProduct(found.id, locale));
  if (!product) return null;
  leaveOldAddress(context, { path, found, paths: product.paths }, (own) => `/products/${own}`);
  const components = product.variants[0]?.components ?? [];
  const bundleHandle = product.attributes.bundle;
  const [related, bundle, parts] = await Promise.all([
    catalog.listRelated(product, locale),
    typeof bundleHandle === "string" ? catalog.getProductByHandle(bundleHandle, locale) : null,
    catalog.listProducts(locale, { ids: components.map((part) => part.product_id) }),
  ]);
  const address = `/products/${product.path}`;
  return {
    props: { context, product, related, bundle, parts: parts.products },
    metadata: pageMetadata(config, {
      locale,
      path: address,
      paths: pathsIn("products", product.paths),
      title: product.title,
      description: product.subtitle || product.description,
      seo: product.seo,
      image: product.image,
    }),
    data: [
      productData(config, product, locale),
      breadcrumbs(context, [
        ...trailOf(product.categories[0]),
        { name: product.title, path: address },
      ]),
    ],
  };
}

/**
 * Prepare the landing page of a bundle.
 *
 * @param store The storefront.
 * @param context What the theme receives.
 * @param path The last part of its address, which is also the one of its product page.
 * @returns The page, or null when there is no such bundle.
 */
export async function landingView<Key extends string>(
  store: Store,
  context: ThemeContext<Key>,
  path: string,
): Promise<View<LandingProps<Key>> | null> {
  const { locale, config } = context;
  const { catalog } = store;
  const found = await catalog.locate("products", path, locale);
  const bundle = found && (await catalog.getProduct(found.id, locale));
  const [first, ...others] = bundle?.variants[0]?.components ?? [];
  if (!bundle || !first) return null;
  leaveOldAddress(context, { path, found, paths: bundle.paths }, (own) => `/bundles/${own}`);
  const ids = [first, ...others].map((part) => part.product_id);
  const { products } = await catalog.listProducts(locale, { ids });
  return {
    props: { context, bundle, parts: products },
    // The product page is the one search engines list; this one is for people who know the store.
    metadata: pageMetadata(config, {
      locale,
      path: `/bundles/${bundle.path}`,
      paths: pathsIn("bundles", bundle.paths),
      title: bundle.title,
      description: bundle.subtitle,
      isPrivate: true,
    }),
    data: [],
  };
}

/**
 * Prepare a page of the products of a category. A visitor who used an old address is sent to the
 * new one.
 *
 * @param store The storefront.
 * @param context What the theme receives.
 * @param path The last part of the address of the category.
 * @param page Which page of its products; the first one by default.
 * @returns The page, or null when there is no such category or page.
 */
export async function categoryView<Key extends string>(
  store: Store,
  context: ThemeContext<Key>,
  path: string,
  page = 1,
): Promise<View<CategoryProps<Key>> | null> {
  const { locale, config } = context;
  const { catalog } = store;
  const found = await catalog.locate("categories", path, locale);
  const category = found && (await catalog.getCategory(found.id, locale));
  if (!category || !Number.isInteger(page) || page < 1) return null;
  const suffix = page === 1 ? "" : `/page/${page}`;
  leaveOldAddress(
    context,
    { path, found, paths: category.paths },
    (own) => `/categories/${own}${suffix}`,
  );
  const { products, count } = await catalog.listProducts(locale, {
    categoryId: category.id,
    limit: CATEGORY_PRODUCTS,
    offset: (page - 1) * CATEGORY_PRODUCTS,
  });
  const pageCount = Math.max(1, Math.ceil(count / CATEGORY_PRODUCTS));
  if (page > pageCount) return null;
  const address = `/categories/${category.path}`;
  return {
    props: { context, category, products, page, pageCount },
    metadata: pageMetadata(config, {
      locale,
      path: `${address}${suffix}`,
      paths: pathsIn("categories", category.paths, suffix),
      title: page === 1 ? category.name : `${category.name} (${page})`,
      description: category.description,
      // The next pages would all have the same title.
      seo: page === 1 ? category.seo : null,
    }),
    data: [
      breadcrumbs(context, [...trailOf(category.parent), { name: category.name, path: address }]),
    ],
  };
}

/**
 * Prepare the list of the articles.
 *
 * @param store The storefront.
 * @param context What the theme receives.
 * @returns The page, or null when there is no article in this language.
 */
export async function articlesView<Key extends string>(
  store: Store,
  context: ThemeContext<Key>,
): Promise<View<ArticlesProps<Key>> | null> {
  const { locale, config, pages } = context;
  const articles = pages.filter(isArticle);
  if (articles.length === 0) return null;
  const lists = await Promise.all(
    config.locales.map(async (other) => [other, await store.pages.list(other)] as const),
  );
  const { title, description } = searchTexts(context, "articles");
  const paths = Object.fromEntries(
    lists.flatMap(([other, list]) => (list.some(isArticle) ? [[other, ARTICLES]] : [])),
  );
  return {
    props: { context, articles },
    metadata: pageMetadata(config, { locale, path: ARTICLES, paths, title, description }),
    data: [breadcrumbs(context, [{ name: title, path: ARTICLES }])],
  };
}

/**
 * Prepare a legal page, an article or any other page. A visitor who used an old address, or one
 * such as `/terms`, is sent to the right one.
 *
 * @param store The storefront.
 * @param context What the theme receives.
 * @param slug Its address as the code writes it, for example `article/choose-a-mug`.
 * @returns The page, or null when there is none.
 */
export async function contentView<Key extends string>(
  store: Store,
  context: ThemeContext<Key>,
  slug: string,
): Promise<View<ContentProps<Key>> | null> {
  const { locale, config, pages } = context;
  const { catalog } = store;
  const page = await store.pages.find(locale, slug);
  if (!page) {
    const moved = await store.pages.moved(locale, slug);
    if (moved) permanentRedirect(publicPath(config, moved.locale, `/${moved.slug}`));
    return null;
  }
  const children: ReactNode = <PageContent page={page} catalog={catalog} config={config} />;
  const path = `/${page.slug}`;
  return {
    props: {
      context,
      page,
      suggestions: isArticle(page) ? suggest(page, pages) : [],
      children,
    },
    metadata: pageMetadata(config, {
      locale,
      path,
      paths: Object.fromEntries(
        Object.entries(page.paths).map(([other, own]) => [other, `/${own}`]),
      ),
      title: page.title,
      description: page.description,
      seo: page.seo,
      image: page.hero?.url,
    }),
    data: [
      ...(isArticle(page) ? [articleData(config, page)] : []),
      breadcrumbs(context, [{ name: page.title, path }]),
    ],
  };
}

/** @param page An article. @param pages All pages. @returns Those that share its tags, then others. */
function suggest(page: PageSummary, pages: readonly PageSummary[]): PageSummary[] {
  const shared = ({ tags }: PageSummary) => tags.filter((tag) => page.tags.includes(tag)).length;
  return pages
    .filter((other) => isArticle(other) && other.slug !== page.slug)
    .sort((a, b) => shared(b) - shared(a))
    .slice(0, SUGGESTIONS);
}

/** @param context What the theme receives. @param page A page. @returns Its title and its summary. */
function searchTexts<Key extends string>(context: ThemeContext<Key>, page: "home" | "articles") {
  // The compiler cannot tell that every theme has these texts, whatever its own are.
  const t = context.t as (key: RequiredText) => string;
  return { title: t(`${page}.title`), description: t(`${page}.description`) };
}

/** @param category A category, if any. @returns Its step in the breadcrumbs. */
function trailOf(category: { name: string; path: string } | null | undefined) {
  return category ? [{ name: category.name, path: `/categories/${category.path}` }] : [];
}

/** @param section A part of the store. @param paths Its paths. @returns The addresses there. */
function pathsIn(section: string, paths: Readonly<Record<string, string>>, suffix = "") {
  return Object.fromEntries(
    Object.entries(paths).map(([locale, path]) => [locale, `/${section}/${path}${suffix}`]),
  );
}

/**
 * Send a visitor to the address of what they asked for, when they used another one.
 *
 * @param context What the theme receives.
 * @param asked The path of the address, what it leads to, and where that is in each language.
 * @param addressOf Writes the address of a path.
 */
function leaveOldAddress(
  { config, locale }: ThemeContext,
  asked: { path: string; found: Located; paths: Readonly<Record<string, string>> },
  addressOf: (path: string) => string,
): void {
  const { path, found, paths } = asked;
  const target = shownIn(config.defaultLocale, locale, found);
  const own = paths[target];
  if (!own || (own === path && target === locale)) return;
  permanentRedirect(publicPath(config, target, addressOf(own)));
}

/** @param context What the theme receives. @param trail The steps after the home page. */
function breadcrumbs(context: ThemeContext, trail: { name: string; path: string }[]): object {
  const { config, locale, t } = context;
  return breadcrumbsData(config, locale, [{ name: t("common.home"), path: "/" }, ...trail]);
}

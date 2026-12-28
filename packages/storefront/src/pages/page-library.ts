import { isPath, type PageRole, PAGE_ROLES, translationFor } from "@moduler/config";
import type { Backend } from "../data/backend.js";
import { PAGES_TAG } from "../data/cache-tags.js";
import type { Located } from "../data/catalog.js";
import type { LiveConfig } from "../data/live-config.js";
import type { Seo } from "../data/types.js";
import { inLanguage, type Picture, type RawPicture } from "./picture.js";

/** A page as lists show it. */
export interface PageSummary {
  id: string;
  locale: string;
  /** Its address as the code writes it, for example `article/how-to-choose`. */
  slug: string;
  title: string;
  description: string;
  kind: "page" | "legal" | "article";
  /** What the store uses it for, such as `terms`. */
  role: PageRole | null;
  tags: string[];
  /** Its main picture, which is also the one of the links shared to it. */
  hero: Picture | null;
  /** Whether the footer links to it. */
  footer: boolean;
  /** The version that visitors agree to. */
  version: string;
  publishedAt: string;
  updatedAt: string;
  seo: Seo;
  /** Its address in each language that has it. */
  paths: Record<string, string>;
}

/** A page with its content. */
export interface Page extends PageSummary {
  /** Markdown, with `{{settings}}` and `{{products:…}}`. */
  source: string;
  /** The pictures of the library that the content shows, by id. */
  media: Record<string, Picture>;
}

/** A page as the backend lists it. */
interface RawPage {
  id: string;
  type: "PAGE" | "LEGAL" | "ARTICLE";
  role: PageRole | null;
  tags: string[];
  hero: RawPicture | null;
  published_at: string;
  texts: {
    locale: string;
    path: string;
    title: string;
    description: string;
    seo: Seo;
    version: string;
    updated_at: string;
  }[];
}

const KINDS = { PAGE: "page", LEGAL: "legal", ARTICLE: "article" } as const;

/** The version of a policy that is not published yet. */
const NO_VERSION = "none";

/** @param page A page. @returns Whether it is an article. */
export function isArticle({ kind }: Pick<PageSummary, "kind">): boolean {
  return kind === "article";
}

/** The pages that the operators published in the admin. */
export class PageLibrary {
  /**
   * @param backend Where the pages are.
   * @param config The config of the store, for its languages.
   */
  constructor(
    private readonly backend: Pick<Backend, "call">,
    private readonly config: Pick<LiveConfig, "read">,
  ) {}

  /**
   * List the pages of a language, the most recent articles first.
   *
   * @param locale The language. `fr-BE` uses the pages of `fr` that it has no version of.
   * @returns The pages, without their content.
   */
  async list(locale: string): Promise<PageSummary[]> {
    const [pages, { locales }] = await Promise.all([this.published(), this.config.read()]);
    return pages.flatMap((page) => summarize(page, locale, locales));
  }

  /**
   * Read a page.
   *
   * @param locale The language.
   * @param slug Its address, for example `article/how-to-choose`.
   * @returns The page, or null when there is none.
   */
  async find(locale: string, slug: string): Promise<Page | null> {
    const page = (await this.list(locale)).find((candidate) => candidate.slug === slug);
    if (!page) return null;
    const { content, media } = await this.backend.call<{
      content: string;
      media: Record<string, RawPicture>;
    }>(`/store/moduler/pages/${page.id}/content`, {
      query: { locale: page.locale },
      cacheTags: [PAGES_TAG],
    });
    return {
      ...page,
      source: content,
      media: Object.fromEntries(
        Object.entries(media).map(([id, picture]) => [id, inLanguage(picture, locale)]),
      ),
    };
  }

  /**
   * Find the page that has a role.
   *
   * @param locale The language.
   * @param role What the store uses it for.
   * @returns The page, or null.
   */
  async withRole(locale: string, role: PageRole): Promise<PageSummary | null> {
    return (await this.list(locale)).find((page) => page.role === role) ?? null;
  }

  /**
   * Get the address of the page that has a role, for a link.
   *
   * @param locale The language.
   * @param role What the store uses it for.
   * @returns The address without the language, for example `/terms`; null while no page has it.
   */
  async pathOf(locale: string, role: PageRole): Promise<string | null> {
    const page = await this.withRole(locale, role);
    return page && `/${page.slug}`;
  }

  /**
   * Find where a page is, from an address that it had, from one that it has in another language, or
   * from the name of its role: `/terms` always leads to the terms.
   *
   * @param locale The language of the address.
   * @param slug The address that nothing has in this language.
   * @returns The page and the language to read it in, or null.
   */
  async moved(locale: string, slug: string): Promise<PageSummary | null> {
    const named = isRole(slug) ? await this.withRole(locale, slug) : null;
    // A page can become an article, and the other way round.
    const path = slug.replace(/^article\//, "");
    if (named || !isPath(path)) return named;
    const { found } = await this.backend.call<{ found: Located | null }>(
      `/store/moduler/addresses/pages/${path}`,
      { query: { locale }, cacheTags: [PAGES_TAG] },
    );
    if (!found) return null;
    const { defaultLocale } = await this.config.read();
    const pages = await this.list(shownIn(defaultLocale, locale, found));
    return pages.find(({ id }) => id === found.id) ?? null;
  }

  /**
   * Get the version of the cookie policy, which every choice is recorded with.
   *
   * @param locale The language.
   * @returns The version; `none` while the page is not published.
   */
  async policyVersion(locale: string): Promise<string> {
    return (await this.withRole(locale, "cookies"))?.version ?? NO_VERSION;
  }

  /** @returns The published pages, in every language. */
  private async published(): Promise<RawPage[]> {
    const { pages } = await this.backend.call<{ pages: RawPage[] }>("/store/moduler/pages", {
      cacheTags: [PAGES_TAG],
    });
    return pages;
  }
}

/** @param slug An address. @returns Whether it is that of a page the store needs. */
function isRole(slug: string): slug is PageRole {
  return (PAGE_ROLES as readonly string[]).includes(slug);
}

/**
 * Describe a page in a language.
 *
 * @param page The page.
 * @param locale The language.
 * @param locales The languages of the store.
 * @returns The page alone in a list; an empty list when it is not written in this language.
 */
function summarize(page: RawPage, locale: string, locales: readonly string[]): PageSummary[] {
  const texts = Object.fromEntries(page.texts.map((text) => [text.locale, text]));
  const text = translationFor(texts, locale);
  if (!text) return [];
  const slugOf = (path: string) => (page.type === "ARTICLE" ? `article/${path}` : path);
  const { type, id, role, tags, hero, published_at } = page;
  return [
    {
      id,
      locale,
      slug: slugOf(text.path),
      title: text.title,
      description: text.description,
      kind: KINDS[type],
      role,
      tags,
      hero: hero && inLanguage(hero, locale),
      // The articles have a list of their own.
      footer: type !== "ARTICLE",
      version: text.version,
      publishedAt: published_at,
      updatedAt: text.updated_at,
      seo: text.seo,
      paths: Object.fromEntries(
        locales.flatMap((other) => {
          const path = translationFor(texts, other)?.path;
          return path ? [[other, slugOf(path)]] : [];
        }),
      ),
    },
  ];
}

/** The address of the list of articles. */
export const ARTICLES = "/article";

/**
 * Choose the language of the page that an old address leads to.
 *
 * @param defaultLocale The main language of the store.
 * @param locale The language of the address.
 * @param found What it leads to.
 * @returns This language. An address without a language that belongs to another one dates from when
 *   that one was the main language, so it leads to the page in that language.
 */
export function shownIn(defaultLocale: string, locale: string, found: Located): string {
  return locale === defaultLocale ? found.locale : locale;
}

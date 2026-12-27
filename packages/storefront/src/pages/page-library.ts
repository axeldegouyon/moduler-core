import { BLOG_PATH, type PageRole, PAGE_ROLES, translationFor } from "@modulerjs/config";
import type { Backend } from "../data/backend.js";
import { PAGES_TAG } from "../data/cache-tags.js";
import type { LiveConfig } from "../data/live-config.js";
import type { Seo } from "../data/types.js";
import { inLanguage, type Picture, type RawPicture } from "./picture.js";

/** A page as lists show it. */
export interface PageSummary {
  id: string;
  locale: string;
  /** Its address in its language, for example `blog/how-to-choose`. */
  slug: string;
  title: string;
  description: string;
  /** `blog` is an article. */
  kind: "page" | "legal" | "blog";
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
  type: "PAGE" | "LEGAL" | "BLOG";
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

const KINDS = { PAGE: "page", LEGAL: "legal", BLOG: "blog" } as const;

/** The version of a policy that is not published yet. */
const NO_VERSION = "none";

/** @param page A page. @returns Whether it is an article of the blog. */
export function isArticle({ kind }: Pick<PageSummary, "kind">): boolean {
  return kind === "blog";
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
   * @param slug Its address.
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
   * Find where a page is, from an address it has in another language, or from the name of its
   * role: `/terms` always leads to the terms.
   *
   * @param locale The language of the visitor.
   * @param slug The address that nothing has in this language.
   * @returns The address in this language, or null.
   */
  async moved(locale: string, slug: string): Promise<string | null> {
    if (isRole(slug)) return (await this.withRole(locale, slug))?.slug ?? null;
    const [pages, { locales }] = await Promise.all([this.published(), this.config.read()]);
    for (const page of pages) {
      if (!page.texts.some(({ path }) => path === slug)) continue;
      const [own] = summarize(page, locale, locales);
      if (own) return own.slug;
    }
    return null;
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
  const { type, id, role, tags, hero, published_at } = page;
  return [
    {
      id,
      locale,
      slug: text.path,
      title: text.title,
      description: text.description,
      kind: KINDS[type],
      role,
      tags,
      hero: hero && inLanguage(hero, locale),
      // The articles have a list of their own.
      footer: type !== "BLOG",
      version: text.version,
      publishedAt: published_at,
      updatedAt: text.updated_at,
      seo: text.seo,
      paths: Object.fromEntries(
        locales.flatMap((other) => {
          const path = translationFor(texts, other)?.path;
          return path ? [[other, path]] : [];
        }),
      ),
    },
  ];
}

/** The address of the list of articles. */
export const BLOG = `/${BLOG_PATH}`;

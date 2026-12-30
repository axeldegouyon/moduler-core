import {
  picturesOfPage,
  type StoreFileInputOf,
  type StoreFileOf,
  storeFileSchema,
} from "../platform/store-file.js";
import { editedLocales, type StoreConfig } from "@moduler/contracts";
import type { MediaLibrary } from "../media/index.js";
import { anyOf, type Db } from "../platform/database.js";
import { invalid, StoreError } from "../platform/errors.js";
import type { PictureFiles } from "../transfer/index.js";
import type { PageDraft, PageRecord, Pages, PageTextInput } from "./pages.js";

type FilePage = StoreFileOf<"page">["pages"][number];
type FilePicture = NonNullable<StoreFileInputOf<"page">["pictures"]>[number];

/** Who the pages and the pictures are from, in place of an operator. */
const AUTHOR = "import";
/** How a page names a picture of the library. */
const MEDIA_ID = /\bmedia:([A-Za-z0-9_-]+)/g;

/**
 * Read the pages, drafts included, and copy the pictures that they show.
 *
 * @param deps The pages, the pictures and where they are copied.
 * @param leftOut Receives the pages that cannot be given, and why.
 * @returns The pages and their pictures.
 */
export async function exportPages(
  deps: { db: Db; pages: Pick<Pages, "all">; pictures: Pick<PictureFiles, "copy"> },
  leftOut: string[],
): Promise<StoreFileInputOf<"page">> {
  const pages = (await deps.pages.all()).map((row) => {
    const page = pageOf(row);
    return { page, shown: shownBy(page) };
  });
  const ids = anyOf(pages.flatMap(({ shown }) => shown));
  const [files, texts] = await Promise.all([
    deps.db.selectFrom("media_file").selectAll().where("id", "=", ids).orderBy("id").execute(),
    deps.db
      .selectFrom("media_text")
      .selectAll()
      .where("media_id", "=", ids)
      .orderBy("locale")
      .execute(),
  ]);
  const copied = new Map<string, FilePicture>();
  for (const { id, file_key, url, name } of files) {
    // A picture of another site stays there: the pages cannot carry it.
    const file = file_key ? await deps.pictures.copy({ file_key, url, name }) : null;
    const own = texts.filter(({ media_id }) => media_id === id);
    const alt = Object.fromEntries(own.map((text) => [text.locale, text.alt]));
    if (file) copied.set(id, { id, file, name, alt });
  }
  const whole = pages.filter(({ page, shown }) => {
    const isWhole = shown.every((id) => copied.has(id));
    if (!isWhole) {
      const [text] = Object.values(page.texts);
      leftOut.push(`Left out of pages: ${text?.path} (one of its pictures is missing)`);
    }
    return isWhole;
  });
  return { type: "page", pictures: [...copied.values()], pages: whole.map(({ page }) => page) };
}

/** Loads the pages of a file, with their pictures. */
export class PagesImport {
  /**
   * @param deps The pages and the pictures of the store.
   * @param readPicture Reads a picture that is next to the file.
   */
  constructor(
    private readonly deps: {
      pages: Pick<Pages, "save" | "all">;
      media: Pick<MediaLibrary, "add" | "change">;
      config: Pick<StoreConfig, "locales" | "preparing">;
    },
    private readonly readPicture: (path: string) => Promise<Buffer>,
  ) {}

  /** @param file A file. @throws {StoreError} If a page is in a language that the store lacks. */
  check({ pages }: Pick<StoreFileOf<"page">, "pages">): void {
    const locales = editedLocales(this.deps.config);
    const used = new Set(pages.flatMap(({ texts }) => Object.keys(texts)));
    const unknown = [...used].filter((locale) => !locales.includes(locale));
    if (unknown.length === 0) return;
    throw invalid(
      `Pages are in a language that the store does not have: ${unknown.join(", ")}. Add it in the admin first`,
    );
  }

  /**
   * Import the pages, and the pictures that the library does not have. A page replaces the one
   * that has the same use or an address of it.
   *
   * @param file The file.
   * @param leftOut Receives what was left as it is.
   * @returns How many pages were created and updated.
   * @throws {StoreError} If a picture is missing, or a page cannot be saved.
   */
  async run(
    file: StoreFileOf<"page">,
    leftOut: string[],
  ): Promise<{ created: number; updated: number }> {
    const count = { created: 0, updated: 0 };
    const mediaIds = await this.#importPictures(file.pictures);
    if (file.pages.length === 0) return count;
    const known = new Set(await this.deps.pages.all());
    for (const page of file.pages) {
      const current = sameAs(page, [...known]);
      // Two pages of a file never replace the same one.
      if (current) known.delete(current);
      if (current?.status === "PUBLISHED" && !page.published) {
        leftOut.push(`The draft "${titleOf(page)}" does not replace the page that is published`);
        continue;
      }
      await this.#save(page, current, mediaIds);
      count[current ? "updated" : "created"] += 1;
    }
    return count;
  }

  /** Save a page as an operator does. */
  async #save(
    page: FilePage,
    current: PageRecord | undefined,
    mediaIds: ReadonlyMap<string, string>,
  ): Promise<void> {
    const { type, role, tags, hero, published, publishedAt } = page;
    const texts = Object.entries(page.texts).map(
      ([locale, { seoTitle, seoDescription, ...text }]) => [
        locale,
        {
          ...text,
          content: text.content.replaceAll(
            MEDIA_ID,
            (_mark, id: string) => `media:${mediaIds.get(id) ?? id}`,
          ),
          ...{ seo_title: seoTitle ?? null, seo_description: seoDescription ?? null },
        },
      ],
    );
    const draft: PageDraft = {
      ...{ type, role, tags, status: published ? "PUBLISHED" : "DRAFT" },
      hero_media_id: hero && (mediaIds.get(hero) ?? hero),
      ...(publishedAt && { published_at: new Date(publishedAt) }),
      texts: {
        // The languages that the file does not have stay.
        ...Object.fromEntries((current?.texts ?? []).map((text) => [text.locale, inputOf(text)])),
        ...Object.fromEntries(texts),
      },
    };
    try {
      const saved = current && { id: current.id, updatedAt: current.updated_at.toISOString() };
      await this.deps.pages.save(draft, AUTHOR, saved);
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      throw new StoreError(error.type, `The page "${titleOf(page)}": ${error.message}`);
    }
  }

  /** @param pictures The pictures of a file. @returns The id that the library gives to each one, by its id in the file. */
  async #importPictures(pictures: StoreFileOf<"page">["pictures"]): Promise<Map<string, string>> {
    const { media } = this.deps;
    const ids = new Map<string, string>();
    for (const { id, file, name = file, alt } of pictures) {
      const content = await this.readPicture(file);
      const kept = await media.add({ name, content, operatorId: AUTHOR });
      ids.set(id, kept.id);
      // What an operator wrote about it in this store stays.
      const missing = Object.entries(alt).filter(([locale]) => !(locale in kept.alt));
      if (missing.length > 0) await media.change(kept.id, { alt: Object.fromEntries(missing) });
    }
    return ids;
  }
}

/** @param row A page of the store. @returns It, as a file writes it. */
function pageOf({ type, status, role, tags, hero_media_id, published_at, texts }: PageRecord) {
  return {
    type,
    published: status === "PUBLISHED",
    role: role as FilePage["role"],
    tags,
    hero: hero_media_id,
    ...(published_at && { publishedAt: published_at.toISOString() }),
    texts: Object.fromEntries(
      texts.map(({ locale, path, title, description, content, seo_title, seo_description }) => [
        locale,
        {
          ...{ path, title, description, content },
          ...(seo_title && { seoTitle: seo_title }),
          ...(seo_description && { seoDescription: seo_description }),
        },
      ]),
    ),
  };
}

/** @param page A page. @returns The ids of the pictures it shows; none when it is not valid. */
function shownBy(page: ReturnType<typeof pageOf>): string[] {
  const { data } = storeFileSchema.safeParse({ type: "page", pages: [page] });
  return data?.type === "page" ? picturesOfPage(data.pages[0]!) : [];
}

/** @param page A page of a file. @param known The pages of the store. @returns The one it replaces. */
function sameAs({ role, texts }: FilePage, known: readonly PageRecord[]): PageRecord | undefined {
  return (
    (role && known.find((page) => page.role === role)) ||
    known.find((page) =>
      page.texts.some(({ locale, path }) => texts[locale]?.path.replace(/^\//, "") === path),
    )
  );
}

/** @param text A text of the store. @returns What an operator writes of it. */
function inputOf(text: PageTextInput): PageTextInput {
  const { path, title, description, content, seo_title, seo_description } = text;
  return { path, title, description, content, seo_title, seo_description };
}

/** @param page A page. @returns Its title, in its first language. */
const titleOf = ({ texts }: FilePage): string => Object.values(texts)[0]!.title;

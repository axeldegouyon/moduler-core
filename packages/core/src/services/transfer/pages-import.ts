import { MedusaError } from "@medusajs/framework/utils";
import type { StoreFile } from "@modulerjs/config";
import type MediaModuleService from "../../modules/media/service";
import type PagesModuleService from "../../modules/pages/service";
import type { PageRecord, PageTextInput } from "../../modules/pages/service";
import type { MediaLibrary } from "../media/media-library";
import type { Pages } from "../pages/pages";
import type { Count } from "./catalog-import";
import { readPicture } from "./picture-files";

type FilePage = StoreFile["pages"][number];

/** Who the pages and the pictures are from, in place of an operator. */
const AUTHOR = "import";

interface Dependencies {
  pages: Pick<Pages, "save">;
  store: Pick<PagesModuleService, "listPages">;
  library: Pick<MediaLibrary, "add">;
  media: Pick<MediaModuleService, "listMediaFiles" | "describe">;
  /** The languages that the store can have pages in. */
  locales: readonly string[];
  /** Where the pictures are. */
  folder: string;
}

/** Loads the pages of a file, with their pictures. */
export class PagesImport {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /** @param file A file. @throws {MedusaError} If a page is in a language that the store lacks. */
  check({ pages }: Pick<StoreFile, "pages">): void {
    const used = new Set(pages.flatMap(({ texts }) => Object.keys(texts)));
    const unknown = [...used].filter((locale) => !this.deps.locales.includes(locale));
    if (unknown.length === 0) return;
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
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
   * @throws {MedusaError} If a picture is missing, or a page cannot be saved.
   */
  async run(file: Pick<StoreFile, "pages" | "pictures">, leftOut: string[]): Promise<Count> {
    await this.importPictures(file.pictures);
    const count: Count = { created: 0, updated: 0 };
    if (file.pages.length === 0) return count;
    const known = new Set(
      await this.deps.store.listPages({}, { relations: ["texts"], take: null as never }),
    );
    for (const page of file.pages) {
      const current = sameAs(page, [...known]);
      // Two pages of a file never replace the same one.
      if (current) known.delete(current);
      if (current?.status === "PUBLISHED" && !page.published) {
        leftOut.push(`The draft "${titleOf(page)}" does not replace the page that is published`);
        continue;
      }
      await this.save(page, current);
      count[current ? "updated" : "created"] += 1;
    }
    return count;
  }

  /** Save a page as an operator does. */
  private async save(page: FilePage, current: PageRecord | undefined): Promise<void> {
    const { type, role, tags, hero, published, publishedAt, texts } = page;
    const draft = {
      type,
      role,
      tags,
      hero_media_id: hero,
      status: published ? ("PUBLISHED" as const) : ("DRAFT" as const),
      ...(publishedAt && { published_at: new Date(publishedAt) }),
      texts: {
        // The languages that the file does not have stay.
        ...Object.fromEntries(
          (current?.texts ?? []).map(({ locale, ...text }) => [locale, inputOf(text)]),
        ),
        ...Object.fromEntries(
          Object.entries(texts).map(([locale, { seoTitle, seoDescription, ...text }]) => [
            locale,
            { ...text, seo_title: seoTitle ?? null, seo_description: seoDescription ?? null },
          ]),
        ),
      },
    };
    try {
      const saved = current && { id: current.id, updatedAt: current.updated_at.toISOString() };
      await this.deps.pages.save(draft, AUTHOR, saved);
    } catch (error) {
      if (!(error instanceof MedusaError)) throw error;
      throw new MedusaError(error.type, `The page "${titleOf(page)}": ${error.message}`);
    }
  }

  /** Add the pictures that the library does not have yet, under the ids that the pages use. */
  private async importPictures(pictures: StoreFile["pictures"]): Promise<void> {
    const { media, library, folder } = this.deps;
    if (pictures.length === 0) return;
    const rows = await media.listMediaFiles(
      { id: pictures.map(({ id }) => id) },
      { select: ["id"], take: null as never },
    );
    const known = new Set(rows.map(({ id }) => id));
    for (const { id, file, name = file, alt } of pictures.filter((one) => !known.has(one.id))) {
      const content = await readPicture(folder, file);
      await library.add({ id, name, content, operatorId: AUTHOR });
      await media.describe(id, alt);
    }
  }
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

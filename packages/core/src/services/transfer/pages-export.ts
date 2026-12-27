import { picturesOfPage, type StoreFileInput, storeFileSchema } from "@modulerjs/config";
import type MediaModuleService from "../../modules/media/service";
import type PagesModuleService from "../../modules/pages/service";
import type { PageRecord } from "../../modules/pages/service";
import type { PictureFiles } from "./picture-files";

type FilePage = NonNullable<StoreFileInput["pages"]>[number];
type FilePicture = NonNullable<StoreFileInput["pictures"]>[number];

interface Dependencies {
  store: Pick<PagesModuleService, "listPages">;
  media: Pick<MediaModuleService, "listMediaFiles">;
  pictures: Pick<PictureFiles, "fromStorage">;
}

/**
 * Read the pages, drafts included, and copy the pictures that they show.
 *
 * @param deps The services it relies on.
 * @param leftOut Receives the pages that cannot be given, and why.
 * @returns The pages and their pictures.
 */
export async function exportPages(
  { store, media, pictures }: Dependencies,
  leftOut: string[],
): Promise<{ pages: FilePage[]; pictures: FilePicture[] }> {
  const rows = await store.listPages(
    {},
    { relations: ["texts"], order: { id: "ASC" }, take: null as never },
  );
  const used = new Map(rows.map((row) => [row.id, shownBy(pageOf(row))]));
  const ids = [...new Set([...used.values()].flat())];
  const files = await media.listMediaFiles(
    { id: ids },
    { relations: ["texts"], order: { id: "ASC" }, take: null as never },
  );
  const copied = new Map<string, FilePicture>();
  for (const { id, file_key, name, texts } of files) {
    const file = await pictures.fromStorage(file_key);
    const alt = Object.fromEntries(texts.map((text) => [text.locale, text.alt]));
    if (file) copied.set(id, { id, file, name, alt });
  }
  const isWhole = (row: PageRecord) => used.get(row.id)!.every((id) => copied.has(id));
  for (const row of rows.filter((one) => !isWhole(one))) {
    leftOut.push(`Left out of pages: ${row.texts[0]?.path} (one of its pictures is missing)`);
  }
  return { pages: rows.filter(isWhole).map(pageOf), pictures: [...copied.values()] };
}

/** @param row A page of the store. @returns It, as a file writes it. */
function pageOf({ type, status, role, tags, hero_media_id, published_at, texts }: PageRecord) {
  return {
    type,
    published: status === "PUBLISHED",
    role: role as FilePage["role"],
    tags,
    hero: hero_media_id,
    ...(published_at && { publishedAt: new Date(published_at).toISOString() }),
    texts: Object.fromEntries(
      [...texts]
        .sort((a, b) => a.locale.localeCompare(b.locale))
        .map(({ locale, path, title, description, content, seo_title, seo_description }) => [
          locale,
          {
            ...{ path, title, description, content },
            ...(seo_title && { seoTitle: seo_title }),
            ...(seo_description && { seoDescription: seo_description }),
          },
        ]),
    ),
  } satisfies FilePage;
}

/** @param page A page. @returns The ids of the pictures it shows; none when it is not valid. */
function shownBy(page: FilePage): string[] {
  const parsed = storeFileSchema.safeParse({ pages: [page] });
  return parsed.success ? picturesOfPage(parsed.data.pages[0]!) : [];
}

import type { MedusaContainer } from "@medusajs/framework/types";
import { MedusaError, Modules } from "@medusajs/framework/utils";
import { cleanPhoto } from "../../lib/photo";
import type MediaModuleService from "../../modules/media/service";
import type { MediaRecord } from "../../modules/media/service";
import type PagesModuleService from "../../modules/pages/service";
import type ShopModuleService from "../../modules/shop/service";

/** Wide enough for a picture as large as the screen of a computer. */
const PICTURE = { maxMegabytes: 20, width: 2560 };
const MAX_NAME = 120;

/** A picture, as the storefront shows it. */
export interface Picture {
  url: string;
  width: number;
  height: number;
  /** What it shows, by language. */
  alt: Record<string, string>;
}

/** Where a picture is shown: a page, or a place of the theme such as `home.hero`. */
export interface MediaUse {
  page_id: string | null;
  title: string;
}

/** The pictures that pages choose from. */
export class MediaLibrary {
  /**
   * @param container Medusa's container, whose file storage keeps the files.
   * @param store What is known of each picture.
   * @param pages The pages that show them.
   * @param shop The places of the theme that show them.
   */
  constructor(
    private readonly container: MedusaContainer,
    private readonly store: MediaModuleService,
    private readonly pages: PagesModuleService,
    private readonly shop: ShopModuleService,
  ) {}

  /**
   * Add a picture.
   *
   * @param input The name and the content of the file, who sends it, and the id it had in another
   *   store, if any.
   * @returns The picture.
   * @throws {MedusaError} If the file is too large or is not a photo.
   */
  async add(input: {
    id?: string;
    name: string;
    content: Buffer;
    operatorId: string;
  }): Promise<MediaRecord> {
    const { content, width, height } = await cleanPhoto(input.content, PICTURE);
    const files = this.container.resolve(Modules.FILE);
    const file = await files.createFiles({
      filename: "picture.webp",
      mimeType: "image/webp",
      content: content.toString("base64"),
      access: "public",
    });
    try {
      const created = await this.store.createMediaFiles({
        ...(input.id && { id: input.id }),
        file_key: file.id,
        url: file.url,
        name: input.name.slice(0, MAX_NAME),
        width,
        height,
        size: content.length,
        uploaded_by: input.operatorId,
      });
      return await this.store.retrieveMediaFile(created.id, { relations: ["texts"] });
    } catch (error) {
      await files.deleteFiles(file.id);
      throw error;
    }
  }

  /**
   * Find where pictures are shown.
   *
   * @param ids The pictures.
   * @returns The pages and the places of the theme, by picture.
   */
  async usesOf(ids: string[]): Promise<Map<string, MediaUse[]>> {
    const uses = new Map<string, MediaUse[]>();
    if (ids.length === 0) return uses;
    const add = (id: string, use: MediaUse) => uses.set(id, [...(uses.get(id) ?? []), use]);
    const [rows, places] = await Promise.all([
      this.pages.listPageMedias(
        { media_id: ids },
        { relations: ["page", "page.texts"], take: null as never },
      ),
      this.shop.listShopPictures({ media_id: ids }, { take: null as never }),
    ]);
    for (const { media_id, page } of rows) {
      add(media_id, { page_id: page.id, title: page.texts[0]?.title ?? page.id });
    }
    for (const { media_id, name } of places) add(media_id, { page_id: null, title: name });
    return uses;
  }

  /**
   * Delete a picture and its file.
   *
   * @param id The picture.
   * @throws {MedusaError} If the shop still shows it; the message says where.
   */
  async remove(id: string): Promise<void> {
    const { file_key } = await this.store.retrieveMediaFile(id);
    const uses = (await this.usesOf([id])).get(id) ?? [];
    if (uses.length > 0) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Still shown by ${uses.map(({ title }) => `"${title}"`).join(", ")}`,
      );
    }
    await this.store.deleteMediaFiles(id);
    await this.container.resolve(Modules.FILE).deleteFiles(file_key);
  }

  /**
   * Read pictures for the storefront.
   *
   * @param ids The pictures.
   * @returns Those that exist, by id.
   */
  async pictures(ids: string[]): Promise<Record<string, Picture>> {
    if (ids.length === 0) return {};
    const rows = await this.store.listMediaFiles(
      { id: ids },
      { relations: ["texts"], take: null as never },
    );
    return Object.fromEntries(
      rows.map(({ id, url, width, height, texts }) => [
        id,
        {
          url,
          width,
          height,
          alt: Object.fromEntries(texts.map(({ locale, alt }) => [locale, alt])),
        },
      ]),
    );
  }
}

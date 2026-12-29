import { createHash } from "node:crypto";
import { sql } from "kysely";
import type { MediaFileTable } from "./tables.js";
import type { Selectable } from "kysely";
import { anyOf, type Db } from "../platform/database.js";
import { notAllowed, notFound } from "../platform/errors.js";
import type { FileStore } from "../platform/files.js";
import { newId } from "../platform/ids.js";
import { cleanPhoto } from "../platform/photo.js";

/** The largest picture an operator may send, and how wide it is kept. */
const PICTURE = { maxMegabytes: 20, width: 2560 };
const MAX_NAME = 120;

/** A picture of the library, with its description in each language. */
export type MediaRecord = Selectable<MediaFileTable> & { alt: Record<string, string> };

/** Where a picture is shown. */
export interface MediaUse {
  kind: "PAGE" | "PRODUCT" | "SHOP";
  id: string | null;
  title: string;
}

/** What the shop needs of a picture. */
export interface Picture {
  url: string;
  width: number | null;
  height: number | null;
  /** By language. */
  alt: Record<string, string>;
}

/** The pictures of the store: products, pages and shop. */
export class MediaLibrary {
  /** @param deps The database and where the files go. */
  constructor(private readonly deps: { db: Db; files: FileStore }) {}

  /**
   * Keep a picture. The same one is kept once, whether it comes as it was sent the first time or
   * as an export of the store gave it.
   *
   * @param input The file and who sends it.
   * @returns The picture.
   * @throws {StoreError} If it is not a photo, or is too large.
   */
  async add(input: { name: string; content: Buffer; operatorId: string }): Promise<MediaRecord> {
    const { db, files } = this.deps;
    const kept = await this.#byContent(input.content);
    if (kept) return kept;
    const { content, width, height } = await cleanPhoto(input.content, PICTURE);
    const known = await this.#byContent(content);
    if (known) return known;
    const id = newId("media");
    const file_key = `media/${id}.webp`;
    const url = await files.save(file_key, content, "image/webp");
    const { numInsertedOrUpdatedRows } = await db
      .insertInto("media_file")
      .values({
        ...{ id, file_key, url, width, height, size: content.length, digest: digestOf(content) },
        name: input.name.slice(0, MAX_NAME),
        uploaded_by: input.operatorId,
      })
      .onConflict((key) => key.column("digest").doNothing())
      .executeTakeFirst();
    // Someone sent the same picture at the same instant.
    if (!numInsertedOrUpdatedRows) await files.remove([file_key]);
    return (await this.#byContent(content))!;
  }

  /**
   * Use a picture that another site shows, by its address.
   *
   * @param url The address.
   * @param db The transaction.
   * @returns The id of the picture.
   */
  async link(url: string, db: Db = this.deps.db): Promise<string> {
    const { id } = await db
      .insertInto("media_file")
      .values({ id: newId("media"), url, name: url.split("/").at(-1)!.slice(0, MAX_NAME) || url })
      // An update that changes nothing, because only a written row is given back.
      .onConflict((key) => key.column("url").doUpdateSet({ url }))
      .returning("id")
      .executeTakeFirstOrThrow();
    return id;
  }

  /**
   * List the pictures, the last one first.
   *
   * @param page Which ones.
   * @returns The pictures, where they are shown, and how many there are.
   */
  async list({ q, limit, offset }: { q?: string; limit: number; offset: number }) {
    const { db } = this.deps;
    const found = db
      .selectFrom("media_file")
      .$if(Boolean(q), (query) => query.where(sql<boolean>`strpos(lower(name), lower(${q})) > 0`));
    const [rows, { count }] = await Promise.all([
      found.select("id").orderBy("created_at", "desc").limit(limit).offset(offset).execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    const ids = rows.map(({ id }) => id);
    const [media, uses] = await Promise.all([this.#read(ids), this.usesOf(ids)]);
    return { media: media.map((one) => ({ ...one, used_by: uses.get(one.id) ?? [] })), count };
  }

  /**
   * Change the name or the descriptions of a picture.
   *
   * @param id The picture.
   * @param changes Its name; its description by language, an empty one to delete it.
   */
  async change(id: string, changes: { name?: string; alt?: Record<string, string> }) {
    await this.deps.db.transaction().execute(async (db) => {
      const { numUpdatedRows } = await db
        .updateTable("media_file")
        .set((row) => ({ name: changes.name?.slice(0, MAX_NAME) ?? row.ref("name") }))
        .where("id", "=", id)
        .executeTakeFirst();
      if (!numUpdatedRows) throw notFound("Unknown picture");
      for (const [locale, alt] of Object.entries(changes.alt ?? {})) {
        if (alt) {
          await db
            .insertInto("media_text")
            .values({ media_id: id, locale, alt })
            .onConflict((key) => key.columns(["media_id", "locale"]).doUpdateSet({ alt }))
            .execute();
        } else {
          await db
            .deleteFrom("media_text")
            .where("media_id", "=", id)
            .where("locale", "=", locale)
            .execute();
        }
      }
    });
    return (await this.#read([id]))[0]!;
  }

  /**
   * Find where pictures are shown.
   *
   * @param ids The pictures.
   * @returns The uses by picture.
   */
  async usesOf(ids: readonly string[]): Promise<Map<string, MediaUse[]>> {
    if (ids.length === 0) return new Map();
    const { rows } = await sql<MediaUse & { media_id: string }>`
      select media_id, 'PAGE' as kind, page_id as id,
        coalesce((select min(title) from page_text where page_text.page_id = shown.page_id), page_id)
          as title
      from page_media shown where media_id = ${anyOf(ids)}
      union
      select media_id, 'PRODUCT', product_id,
        coalesce((select min(title) from product_text where product_text.product_id = shown.product_id),
          product.handle)
      from product_media shown join product on product.id = shown.product_id
      where media_id = ${anyOf(ids)} and product.deleted_at is null
      union
      select media_id, 'SHOP', null, name from shop_picture where media_id = ${anyOf(ids)}
    `.execute(this.deps.db);
    const uses = Map.groupBy(rows, ({ media_id }) => media_id);
    return new Map([...uses].map(([id, all]) => [id, all.map(({ media_id: _id, ...use }) => use)]));
  }

  /**
   * Delete a picture.
   *
   * @param id The picture.
   * @throws {StoreError} If something still shows it.
   */
  async remove(id: string): Promise<void> {
    const { db, files } = this.deps;
    const uses = (await this.usesOf([id])).get(id) ?? [];
    if (uses.length > 0) {
      throw notAllowed(`Still shown by ${uses.map(({ title }) => `"${title}"`).join(", ")}`);
    }
    // A deleted product may still name it.
    const row = await db.transaction().execute(async (transaction) => {
      await transaction.deleteFrom("product_media").where("media_id", "=", id).execute();
      return transaction
        .deleteFrom("media_file")
        .where("id", "=", id)
        .returning("file_key")
        .executeTakeFirst();
    });
    if (!row) throw notFound("Unknown picture");
    if (row.file_key) await files.remove([row.file_key]);
  }

  /**
   * Get the pictures of a page.
   *
   * @param ids The pictures.
   * @returns What the shop needs of them, by id; unknown ones are left out.
   */
  async pictures(ids: readonly string[]): Promise<Record<string, Picture>> {
    const rows = await this.#read(ids);
    return Object.fromEntries(
      rows.map(({ id, url, width, height, alt }) => [id, { url, width, height, alt }]),
    );
  }

  /** @param content A file. @returns The picture that holds it. */
  async #byContent(content: Buffer): Promise<MediaRecord | undefined> {
    const row = await this.deps.db
      .selectFrom("media_file")
      .select("id")
      .where("digest", "=", digestOf(content))
      .executeTakeFirst();
    return row && (await this.#read([row.id]))[0];
  }

  /** @param ids The pictures. @returns Them, in the same order. */
  async #read(ids: readonly string[]): Promise<MediaRecord[]> {
    if (ids.length === 0) return [];
    const { db } = this.deps;
    const [rows, texts] = await Promise.all([
      db.selectFrom("media_file").selectAll().where("id", "=", anyOf(ids)).execute(),
      db.selectFrom("media_text").selectAll().where("media_id", "=", anyOf(ids)).execute(),
    ]);
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      const own = texts.filter(({ media_id }) => media_id === id);
      return row
        ? [{ ...row, alt: Object.fromEntries(own.map(({ locale, alt }) => [locale, alt])) }]
        : [];
    });
  }
}

/** @param content A file. @returns What tells it from every other. */
const digestOf = (content: Buffer): string => createHash("sha256").update(content).digest("hex");

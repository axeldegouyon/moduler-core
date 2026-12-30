import {
  editedLocales,
  isPagePath,
  isPath,
  mediaInPage,
  PAGE_ROLES,
  type PageRole,
  pathFromTitle,
  type StoreConfig,
  translationFor,
  unknownPageSettings,
} from "@moduler/contracts";
import { type Selectable, sql } from "kysely";
import { type Addresses, languageOf } from "../addresses/index.js";
import type { MediaLibrary, Picture } from "../media/index.js";
import { type Changes, touch } from "../platform/changes.js";
import { anyOf, anywhere, type Db, lockKey } from "../platform/database.js";
import { conflict, invalid, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { PAGES } from "../tags/index.js";
import type { PageTable, PageTextTable } from "./tables.js";

type PageRow = Selectable<PageTable>;
type PageTextRow = Omit<Selectable<PageTextTable>, "page_id">;

/** A page with all its languages. */
export type PageRecord = PageRow & { texts: PageTextRow[] };

/** A page in one language, as an operator writes it. */
export interface PageTextInput {
  /** Left empty, it is made from the title. */
  path: string;
  title: string;
  description: string;
  content: string;
  seo_title: string | null;
  seo_description: string | null;
}

/** A whole page, as an operator saves it. */
export interface PageDraft {
  type: PageRow["type"];
  status: PageRow["status"];
  /** What the store uses it for, such as `terms`. */
  role: string | null;
  tags: string[];
  hero_media_id: string | null;
  /** When it was first shown, for a page that comes from another store; now by default. */
  published_at?: Date;
  /** By language. */
  texts: Readonly<Record<string, PageTextInput>>;
}

/** Which pages the admin lists. */
export interface PageSearch {
  q?: string;
  type?: PageRow["type"];
  limit: number;
  offset: number;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  addresses: Pick<Addresses, "remember" | "forget">;
  media: Pick<MediaLibrary, "pictures">;
  config: Pick<StoreConfig, "locales" | "preparing" | "defaultLocale" | "modules">;
}

/** The pages, the legal texts and the articles that the operators write. */
export class Pages {
  /** @param deps The database, the addresses and the pictures. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Create a page, or replace one with all its languages.
   *
   * @param draft The whole page.
   * @param operatorId Who saves it.
   * @param known The page to replace, and when the operator opened it.
   * @returns The page.
   * @throws {StoreError} If a text, an address or a picture is not valid, or if someone else saved
   *   the page meanwhile.
   */
  async save(
    draft: PageDraft,
    operatorId: string,
    known?: { id: string; updatedAt: string },
  ): Promise<PageRecord> {
    this.#check(draft);
    const texts = Object.fromEntries(
      Object.entries(draft.texts).map(([locale, text]) => [
        locale,
        { ...text, path: addressOf(draft.type, locale, text, this.deps.config.modules) },
      ]),
    );
    const mediaIds = await this.#picturesOf(draft);
    return this.deps.changes.run(async (db) => {
      // One page at a time: they share their uses and their addresses.
      await lockKey(db, "texts:PAGE");
      const current = known ? await this.read(known.id, db) : undefined;
      if (known && current!.updated_at.getTime() !== new Date(known.updatedAt).getTime()) {
        throw conflict("Someone else changed this page: reload it first");
      }
      await this.#assertFree(db, texts, known?.id);
      await this.#takeRole(db, draft, current);
      const { type, status, role, tags, hero_media_id } = draft;
      const now = new Date();
      const values = {
        ...{ type, status, role, tags, hero_media_id, updated_by: operatorId, updated_at: now },
        published_at:
          draft.published_at ?? current?.published_at ?? (status === "PUBLISHED" ? now : null),
      };
      const id = current?.id ?? newId("page");
      if (current) await db.updateTable("page").set(values).where("id", "=", id).execute();
      else
        await db
          .insertInto("page")
          .values({ id, ...values, created_by: operatorId })
          .execute();
      await this.#writeTexts(db, id, current?.texts ?? [], texts, now);
      await db.deleteFrom("page_media").where("page_id", "=", id).execute();
      if (mediaIds.length > 0) {
        const shown = mediaIds.map((media_id) => ({ page_id: id, media_id }));
        await db.insertInto("page_media").values(shown).execute();
      }
      touch(db, PAGES);
      return this.read(id, db);
    });
  }

  /**
   * Publish a page, or turn it back into a draft. Nothing else of it changes.
   *
   * @param id The page.
   * @param status What it becomes.
   * @param operatorId Who asks.
   * @throws {StoreError} If the page cannot be shown as it is, or the store needs it.
   */
  async turn(id: string, status: PageRow["status"], operatorId: string): Promise<void> {
    const page = await this.read(id);
    if (page.status === status) return;
    const { type, role, tags, hero_media_id, updated_at } = page;
    const texts = Object.fromEntries(
      page.texts.map(({ locale, version: _version, written_at: _writtenAt, ...text }) => [
        locale,
        text,
      ]),
    );
    const draft = { type, role, tags, hero_media_id, status, texts };
    await this.save(draft, operatorId, { id, updatedAt: updated_at.toISOString() });
  }

  /** @param id A page to delete. @throws {StoreError} If the store needs it. */
  async remove(id: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      await lockKey(db, "texts:PAGE");
      if (isNeeded(await this.read(id, db))) throw needed();
      await db.deleteFrom("page").where("id", "=", id).execute();
      await this.deps.addresses.forget(db, "PAGE", id);
      touch(db, PAGES);
    });
  }

  /** @param id A page. @param db A transaction, if there is one. @returns It, in every language. */
  async read(id: string, db: Db = this.deps.db): Promise<PageRecord> {
    const row = await db.selectFrom("page").selectAll().where("id", "=", id).executeTakeFirst();
    if (!row) throw notFound("Unknown page");
    return (await this.#withTexts([row], db))[0]!;
  }

  /** @param search Which ones. @returns The pages, the last changed first, and how many match. */
  async list({ q, type, limit, offset }: PageSearch) {
    const { db, config } = this.deps;
    const found = db
      .selectFrom("page")
      .$if(Boolean(type), (query) => query.where("type", "=", type!))
      .$if(Boolean(q), (query) =>
        query.where(({ exists, selectFrom }) =>
          exists(
            selectFrom("page_text")
              .select("page_id")
              .whereRef("page_id", "=", "page.id")
              .where((row) =>
                row.or([
                  row("title", "ilike", anywhere(q!)),
                  row("path", "ilike", anywhere(q!)),
                  row("content", "ilike", anywhere(q!)),
                ]),
              ),
          ),
        ),
      );
    const [rows, { count }] = await Promise.all([
      found
        .selectAll()
        .orderBy("updated_at", "desc")
        .orderBy("id")
        .limit(limit)
        .offset(offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    const pages = (await this.#withTexts(rows)).map(
      ({ id, type, status, role, updated_at, texts }) => ({
        ...{ id, type, status, role, updated_at },
        title:
          (texts.find(({ locale }) => locale === config.defaultLocale) ?? texts[0])?.title ?? id,
        locales: texts.map(({ locale }) => locale).sort(),
      }),
    );
    return { pages, count };
  }

  /** @returns Every page that visitors may read, without its content, the newest first. */
  async published() {
    const rows = await this.deps.db
      .selectFrom("page")
      .selectAll()
      .where("status", "=", "PUBLISHED")
      .orderBy("published_at", "desc")
      .orderBy("id")
      .execute();
    const [pages, heroes] = await Promise.all([
      this.#withTexts(rows),
      this.deps.media.pictures(rows.flatMap(({ hero_media_id }) => hero_media_id ?? [])),
    ]);
    return pages.map(({ id, type, role, tags, hero_media_id, published_at, texts }) => ({
      ...{ id, type, role, tags },
      hero: (hero_media_id && heroes[hero_media_id]) || null,
      published_at: published_at!.toISOString(),
      texts: texts.map((text) => ({
        ...{ locale: text.locale, path: text.path, title: text.title },
        description: text.description,
        seo: { title: text.seo_title, description: text.seo_description },
        // What a customer agreed to can be named by its day and its number.
        version: `${text.written_at.toISOString().slice(0, 10)}.${text.version}`,
        updated_at: text.written_at.toISOString(),
      })),
    }));
  }

  /**
   * List what the store still needs: each use that no published page has in one of its languages.
   *
   * @returns The uses, with the page that is being written for each one, if there is one.
   */
  async missing(): Promise<{ role: PageRole; locales: string[]; page_id: string | null }[]> {
    const { db, config } = this.deps;
    const rows = await db
      .selectFrom("page")
      .leftJoin("page_text", "page_text.page_id", "page.id")
      .select(["page.id", "page.role", "page.status", "page_text.locale"])
      .where("page.role", "=", anyOf([...PAGE_ROLES]))
      .execute();
    return PAGE_ROLES.flatMap((role) => {
      const own = rows.filter((row) => row.role === role);
      const written = Object.fromEntries(own.map(({ locale }) => [locale, true]));
      const locales = config.locales.filter(
        (locale) => own[0]?.status !== "PUBLISHED" || !translationFor(written, locale),
      );
      return locales.length > 0 ? [{ role, locales, page_id: own[0]?.id ?? null }] : [];
    });
  }

  /** @returns The uses that a page has already, and whether the store has any page. */
  async used(): Promise<{ roles: Set<string>; isEmpty: boolean }> {
    const rows = await this.deps.db.selectFrom("page").select("role").execute();
    return { roles: new Set(rows.flatMap(({ role }) => role ?? [])), isEmpty: rows.length === 0 };
  }

  /**
   * Read the content of a page that visitors may read.
   *
   * @param id The page.
   * @param locale The language. `fr-BE` falls back on `fr`.
   * @returns Its Markdown and the pictures it shows.
   * @throws {StoreError} If there is no such page in this language.
   */
  async content(
    id: string,
    locale: string,
  ): Promise<{ content: string; media: Record<string, Picture> }> {
    const { db, media } = this.deps;
    const rows = await db
      .selectFrom("page_text")
      .innerJoin("page", "page.id", "page_text.page_id")
      .select(["page_text.locale", "page_text.content"])
      .where("page.id", "=", id)
      .where("page.status", "=", "PUBLISHED")
      .execute();
    const content = translationFor(
      Object.fromEntries(rows.map((row) => [row.locale, row.content])),
      locale,
    );
    if (content === undefined) throw notFound("Unknown page");
    return { content, media: await media.pictures(mediaInPage(content)) };
  }

  /** @param rows Pages. @param db The database. @returns Them, in the same order, with their texts. */
  async #withTexts(rows: readonly PageRow[], db: Db = this.deps.db): Promise<PageRecord[]> {
    if (rows.length === 0) return [];
    const texts = await db
      .selectFrom("page_text")
      .selectAll()
      .where("page_id", "=", anyOf(rows.map(({ id }) => id)))
      .orderBy("locale")
      .execute();
    const own = Map.groupBy(texts, ({ page_id }) => page_id);
    return rows.map((row) => ({
      ...row,
      texts: (own.get(row.id) ?? []).map(({ page_id: _pageId, ...text }) => text),
    }));
  }

  /** @param draft A page. @throws {StoreError} If it cannot be saved as it is. */
  #check({ role, texts }: PageDraft): void {
    const locales = Object.keys(texts);
    if (locales.length === 0) throw invalid("Write the page in one language at least");
    const unknown = locales.filter((locale) => !editedLocales(this.deps.config).includes(locale));
    if (unknown.length > 0) throw invalid(`The store has no language ${unknown.join(", ")}`);
    if (role && !(PAGE_ROLES as readonly string[]).includes(role)) throw invalid("Unknown use");
    for (const [locale, { content }] of Object.entries(texts)) {
      const [key] = unknownPageSettings(content, this.deps.config);
      if (key) throw invalid(`The page (${locale}) names a setting it cannot show: ${key}`);
    }
  }

  /** @param draft A page. @returns Its pictures. @throws {StoreError} If one does not exist. */
  async #picturesOf({ hero_media_id, texts }: PageDraft): Promise<string[]> {
    const ids = [
      ...new Set([
        ...(hero_media_id ? [hero_media_id] : []),
        ...Object.values(texts).flatMap(({ content }) => mediaInPage(content)),
      ]),
    ];
    const found = await this.deps.media.pictures(ids);
    const missing = ids.filter((id) => !found[id]);
    if (missing.length > 0) throw invalid(`The library has no picture ${missing.join(", ")}`);
    return ids;
  }

  /** Refuse an address that another page has in the same language, whatever the country. */
  async #assertFree(db: Db, texts: PageDraft["texts"], pageId?: string): Promise<void> {
    const paths = Object.values(texts).map(({ path }) => path);
    const taken = await db
      .selectFrom("page_text")
      .select(["page_id", "locale", "path"])
      .where("path", "=", anyOf(paths))
      .execute();
    for (const [locale, { path }] of Object.entries(texts)) {
      const isTaken = taken.some(
        (row) =>
          row.page_id !== pageId &&
          row.path === path &&
          languageOf(row.locale) === languageOf(locale),
      );
      if (isTaken) throw conflict(`Another page (${locale}) has the address "${path}"`);
    }
  }

  /** Give the page its use. A page that is published takes it from the one that had it. */
  async #takeRole(db: Db, draft: PageDraft, current: PageRow | undefined): Promise<void> {
    if (current && isNeeded(current)) {
      if (draft.status !== "PUBLISHED" || draft.role !== current.role) throw needed();
    }
    if (!draft.role) return;
    const holder = await db
      .selectFrom("page")
      .select(["id", "role", "status"])
      .where("role", "=", draft.role)
      .executeTakeFirst();
    if (!holder || holder.id === current?.id) return;
    if (draft.status !== "PUBLISHED" && isNeeded(holder)) {
      throw notAllowed("A published page has this use: publish this one to replace it");
    }
    await db
      .updateTable("page")
      .set({ role: null, updated_at: new Date() })
      .where("id", "=", holder.id)
      .execute();
  }

  /** Write each language, and count the versions of what customers agree to. */
  async #writeTexts(
    db: Db,
    page_id: string,
    before: readonly PageTextRow[],
    texts: PageDraft["texts"],
    now: Date,
  ): Promise<void> {
    const left = before.filter(({ locale, path }) => texts[locale]?.path !== path);
    const addresses = left.map(({ locale, path }) => ({ locale, path }));
    await this.deps.addresses.remember(db, "PAGE", page_id, addresses);
    // All of them again: two languages may swap their addresses.
    await db.deleteFrom("page_text").where("page_id", "=", page_id).execute();
    const rows = Object.entries(texts).map(([locale, text]) => {
      const known = before.find((row) => row.locale === locale);
      const isSame = known?.title === text.title && known.content === text.content;
      return {
        ...{ page_id, locale, path: text.path, title: text.title, content: text.content },
        description: text.description,
        ...{ seo_title: text.seo_title, seo_description: text.seo_description },
        version: known ? known.version + (isSame ? 0 : 1) : 1,
        written_at: isSame ? known.written_at : now,
      };
    });
    await db.insertInto("page_text").values(rows).execute();
  }

  /** @returns Every page, drafts included, the first one first. */
  async all(): Promise<PageRecord[]> {
    const rows = await this.deps.db.selectFrom("page").selectAll().orderBy("id").execute();
    return this.#withTexts(rows);
  }
}

/** @param page A page. @returns Whether the store has nothing else for what it uses it for. */
function isNeeded({ role, status }: Pick<PageRow, "role" | "status">): boolean {
  return role !== null && status === "PUBLISHED";
}

/** @returns The refusal of what would leave the store without one of its pages. */
const needed = () =>
  notAllowed("The store needs this page: publish another one with the same use first");

/**
 * Get the address of a page, from its title when the operator chose none.
 *
 * @param type The type of the page: the articles have a section of their own.
 * @param locale Its language, for the message.
 * @param text Its texts.
 * @param modules The modules of the store, which have pages too.
 * @returns The last part of the address.
 * @throws {StoreError} If it cannot be one.
 */
function addressOf(
  type: PageRow["type"],
  locale: string,
  text: PageTextInput,
  modules: StoreConfig["modules"],
): string {
  const path = text.path.replace(/^\//, "") || pathFromTitle(text.title);
  if (!path) {
    throw invalid(`Write the address of the page (${locale}): its title has no plain letters`);
  }
  if (!isPath(path)) {
    throw invalid(
      `"${path}" (${locale}) cannot be an address: use small letters, digits and hyphens`,
    );
  }
  // Only what is no article lives beside the addresses of the store.
  if (type !== "ARTICLE" && !isPagePath(path, modules)) {
    throw invalid(`The store uses "${path}" (${locale}) itself: choose another address`);
  }
  return path;
}

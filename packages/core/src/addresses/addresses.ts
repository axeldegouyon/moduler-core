import {
  editedLocales,
  isPath,
  pathFromTitle,
  type StoreConfig,
  translationFor,
} from "@moduler/contracts";
import { sql } from "kysely";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, lockKey } from "../platform/database.js";
import { conflict, invalid } from "../platform/errors.js";

/** What has an address of its own. */
export type PathKind = "PRODUCT" | "CATEGORY" | "PAGE";
/** What gets its address from its title. */
export type CatalogKind = Exclude<PathKind, "PAGE">;

export interface LocalPath {
  locale: string;
  path: string;
}

/** What an address leads to. */
export interface Located {
  id: string;
  /** Not the one of the page: it has this address in another language only. */
  locale: string;
}

/** An address that is wanted. */
export interface PathWanted {
  locale: string;
  /** The one that someone chose; null to make one. */
  path: string | null;
  /** What it is made from: the first one that gives something. */
  names: readonly (string | null | undefined)[];
}

const TABLES = {
  PRODUCT: { text: "product_text", owner: "product_id", record: "product" },
  CATEGORY: { text: "category_text", owner: "category_id", record: "category" },
  PAGE: { text: "page_text", owner: "page_id", record: "page" },
} as const;
const VISIBLE = {
  PRODUCT: sql`record.status = 'PUBLISHED' and record.deleted_at is null`,
  CATEGORY: sql`record.is_published and record.deleted_at is null`,
  PAGE: sql`record.status = 'PUBLISHED'`,
} as const;
const NAMES = { PRODUCT: "product", CATEGORY: "category", PAGE: "page" } as const;
/** Leaves room for a number at the end. */
const MAX_BASE = 75;

/** @param locale A locale. @returns Its language. */
export const languageOf = (locale: string): string => locale.split("-")[0]!;

/**
 * List the languages where a text is written once: a country uses the texts of its language, so it
 * needs none of its own.
 *
 * @param config The languages of the store.
 * @returns The locales.
 */
export function ownLocales(config: Pick<StoreConfig, "locales" | "preparing">): string[] {
  const locales = editedLocales(config);
  return locales.filter((locale) => {
    const language = languageOf(locale);
    return language === locale || !locales.includes(language);
  });
}

/** The addresses of the products, the categories and the pages, today's and the former ones. */
export class Addresses {
  /** @param deps The database and the languages. */
  constructor(
    private readonly deps: {
      db: Db;
      changes: Changes;
      config: Pick<StoreConfig, "locales" | "preparing" | "defaultLocale">;
    },
  ) {}

  /**
   * Choose the addresses of a product or of a category. Two languages may share one; two products
   * of a same language may not.
   *
   * @param db The transaction. It holds the choice of the others until it ends.
   * @param kind What it is.
   * @param id Its id.
   * @param wanted One per language.
   * @returns The path by language.
   * @throws {StoreError} If someone chose one that cannot be, or is taken.
   */
  async choose(
    db: Db,
    kind: CatalogKind,
    id: string,
    wanted: readonly PathWanted[],
  ): Promise<Record<string, string>> {
    if (wanted.length === 0) return {};
    const { text, owner } = TABLES[kind];
    await lockKey(db, `texts:${kind}`);
    const bases = wanted.map((one) => ({ ...one, base: one.path || this.#made(one.names, id) }));
    // What may be in the way: the same path, or the same with a number.
    const { rows: taken } = await sql<LocalPath>`
      select locale, path from ${sql.table(text)}
      where ${sql.ref(owner)} <> ${id}
        and (path = ${anyOf(bases.map(({ base }) => base))}
          or regexp_replace(path, '-[0-9]+$', '') = ${anyOf(
            bases.map(({ base }) => base.slice(0, MAX_BASE).replace(/-$/, "")),
          )})`.execute(db);
    const isFree = (locale: string, path: string) =>
      !taken.some((one) => one.path === path && languageOf(one.locale) === languageOf(locale));
    return Object.fromEntries(
      bases.map(({ locale, path, base }) => {
        if (path) {
          if (!isPath(path)) {
            throw invalid(
              `"${path}" (${locale}) cannot be an address: use small letters, digits and hyphens`,
            );
          }
          if (!isFree(locale, path)) {
            throw conflict(`Another ${NAMES[kind]} (${locale}) has the address "${path}"`);
          }
          return [locale, path];
        }
        let free = base;
        for (let number = 2; !isFree(locale, free); number++) {
          free = `${base.slice(0, MAX_BASE).replace(/-$/, "")}-${number}`;
        }
        return [locale, free];
      }),
    );
  }

  /**
   * Keep the addresses that something leaves, so that the links to them still work.
   *
   * @param db The transaction.
   * @param kind What it is.
   * @param entityId Its id.
   * @param paths The addresses that it leaves.
   */
  async remember(
    db: Db,
    kind: PathKind,
    entityId: string,
    paths: readonly LocalPath[],
  ): Promise<void> {
    if (paths.length === 0) return;
    await db
      .insertInto("path_record")
      .values(paths.map((path) => ({ ...path, kind, entity_id: entityId })))
      .onConflict((key) =>
        key.columns(["kind", "locale", "path"]).doUpdateSet({ entity_id: entityId }),
      )
      .execute();
  }

  /** @param db The transaction. @param kind What it is. @param entityId What is erased for good. */
  async forget(db: Db, kind: PathKind, entityId: string): Promise<void> {
    await db
      .deleteFrom("path_record")
      .where("kind", "=", kind)
      .where("entity_id", "=", entityId)
      .execute();
  }

  /**
   * Read the addresses of products or of categories in every language of the store.
   *
   * @param kind What they are.
   * @param rows Their id and their name in the files.
   * @returns The path by language, by id.
   */
  async pathsOf(
    kind: CatalogKind,
    rows: readonly { id: string; handle: string }[],
  ): Promise<Record<string, Record<string, string>>> {
    const { text, owner } = TABLES[kind];
    const { rows: known } = await sql<LocalPath & { id: string }>`
      select ${sql.ref(owner)} as id, locale, path from ${sql.table(text)}
      where ${sql.ref(owner)} = ${anyOf(rows.map(({ id }) => id))}`.execute(this.deps.db);
    const own = Map.groupBy(known, ({ id }) => id);
    return Object.fromEntries(
      rows.map(({ id, handle }) => [id, this.inEachLanguage(own.get(id) ?? [], handle)]),
    );
  }

  /**
   * Say what the address of something is in each language of the store.
   *
   * @param paths Those that it has.
   * @param handle Its name in the files, for a language that was just added.
   * @returns The path by language.
   */
  inEachLanguage(paths: readonly LocalPath[], handle: string): Record<string, string> {
    const byLocale = Object.fromEntries(paths.map(({ locale, path }) => [locale, path]));
    return Object.fromEntries(
      this.deps.config.locales.map((locale) => [
        locale,
        translationFor(byLocale, locale) ?? handle,
      ]),
    );
  }

  /**
   * Read every address that products or categories have, or had.
   *
   * @param kind What they are.
   * @param rows Their id and their name in the files.
   * @returns The addresses by id.
   */
  async everyPathOf(
    kind: CatalogKind,
    rows: readonly { id: string; handle: string }[],
  ): Promise<Record<string, LocalPath[]>> {
    const [current, old] = await Promise.all([
      this.pathsOf(kind, rows),
      this.deps.db
        .selectFrom("path_record")
        .select(["entity_id", "locale", "path"])
        .where("kind", "=", kind)
        .where("entity_id", "=", anyOf(rows.map(({ id }) => id)))
        .execute(),
    ]);
    return Object.fromEntries(
      rows.map(({ id }) => [
        id,
        [
          ...Object.entries(current[id]!).map(([locale, path]) => ({ locale, path })),
          ...old.flatMap(({ entity_id, ...path }) => (entity_id === id ? [path] : [])),
        ],
      ]),
    );
  }

  /**
   * Find what an address leads to: first what has it now in this language, then what had it, then
   * what has it in another language.
   *
   * @param kind What is looked for.
   * @param path The last part of the address.
   * @param locale The language of the page.
   * @returns It, or null when nobody may see anything there.
   */
  async locate(kind: PathKind, path: string, locale: string): Promise<Located | null> {
    if (!isPath(path)) return null;
    const { text, owner, record } = TABLES[kind];
    const { rows } = await sql<{ id: string; locale: string; is_old: boolean }>`
      select found.id, found.locale, found.is_old
      from (
        select ${sql.ref(owner)} as id, locale, false as is_old from ${sql.table(text)}
        where path = ${path}
        union all
        select entity_id, locale, true from path_record where kind = ${kind} and path = ${path}
      ) found join ${sql.table(record)} record on record.id = found.id
      where ${VISIBLE[kind]}`.execute(this.deps.db);
    const { locales } = this.deps.config;
    const rankOf = (row: { locale: string; is_old: boolean }) => {
      const language = languageOf(row.locale) === languageOf(locale) ? 1 : 4;
      return (row.locale === locale ? 0 : language) + (row.is_old ? 2 : 0);
    };
    const [first] = rows
      .map((row) => ({ ...row, rank: rankOf(row) }))
      .filter((row) => row.rank < 4 || locales.includes(row.locale))
      .sort((a, b) => a.rank - b.rank);
    if (first) return { id: first.id, locale: first.rank < 4 ? locale : first.locale };
    if (kind === "PAGE") return null;
    const { rows: named } = await sql<{ id: string }>`
      select id from ${sql.table(record)} record
      where handle = ${path} and ${VISIBLE[kind]}`.execute(this.deps.db);
    return named[0] ? { id: named[0].id, locale } : null;
  }

  /** @param names What a path may be made from. @param id What always gives one. @returns A path. */
  #made(names: PathWanted["names"], id: string): string {
    for (const name of [...names, id]) {
      const path = pathFromTitle(name ?? "");
      if (path) return path;
    }
    throw new Error("An id always gives an address");
  }
}

import type { Context } from "@medusajs/framework/types";
import {
  generateEntityId,
  InjectTransactionManager,
  MedusaContext,
  MedusaError,
  MedusaService,
} from "@medusajs/framework/utils";
import { lockKey, sql } from "../../lib/sql";
import { CategoryText, ProductText } from "./models";

/** The part of the catalog that a text is about. */
export type CatalogKind = "PRODUCT" | "CATEGORY";

/** What a product or a category has in one language. */
export interface CatalogText {
  path: string;
  seo_title: string | null;
  seo_description: string | null;
}

/** Texts by record, then by language. */
export type CatalogTexts = Record<string, Record<string, CatalogText>>;

/** A text whose path can change when it is taken: `mug` becomes `mug-2`. */
export interface TextWanted extends CatalogText {
  /** The product or the category. */
  id: string;
  locale: string;
}

/** Where the texts of each kind are. These names are written in the statements as they are. */
const TABLES: Readonly<Record<CatalogKind, { table: string; owner: string; prefix: string }>> = {
  PRODUCT: { table: "product_text", owner: "product_id", prefix: "prodtxt" },
  CATEGORY: { table: "category_text", owner: "category_id", prefix: "pcattxt" },
};
const NAMES: Readonly<Record<CatalogKind, string>> = { PRODUCT: "product", CATEGORY: "category" };
/** Long enough for a number after a path, whose length is limited. */
const MAX_BASE = 75;

/** The addresses of the products and the categories, and what search engines show, by language. */
export default class CatalogTextsModuleService extends MedusaService({
  CategoryText,
  ProductText,
}) {
  /**
   * Write what a product or a category has in some languages.
   *
   * @param kind Which of them it is.
   * @param id Its id.
   * @param texts Its texts by language; null deletes one. The other languages stay.
   * @param made Other texts of it, whose path was made and not chosen.
   * @param sharedContext Medusa's transaction context.
   * @throws {MedusaError} If another one has the same path, also in another country of the language.
   */
  @InjectTransactionManager()
  async save(
    kind: CatalogKind,
    id: string,
    texts: Readonly<Record<string, CatalogText | null>>,
    made: readonly TextWanted[] = [],
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    const { table, owner } = TABLES[kind];
    // One at a time: two of them could take the same path.
    await lockKey(sharedContext, `texts:${kind}`);
    const removed = [
      ...Object.keys(texts).filter((locale) => !texts[locale]),
      ...made.map(({ locale }) => locale),
    ];
    if (removed.length > 0) {
      await sql(sharedContext, `delete from ${table} where ${owner} = ? and locale in (?)`, [
        id,
        removed,
      ]);
    }
    await this.replace(kind, id, texts, sharedContext);
    await this.complete(kind, made, sharedContext);
  }

  /** Write texts whose paths were chosen. @throws {MedusaError} If one of them is taken. */
  private async replace(
    kind: CatalogKind,
    id: string,
    texts: Readonly<Record<string, CatalogText | null>>,
    sharedContext: Context,
  ): Promise<void> {
    const { table, owner, prefix } = TABLES[kind];
    const rows = Object.entries(texts).flatMap(([locale, text]) =>
      text ? [{ ...text, id: generateEntityId(undefined, prefix), locale }] : [],
    );
    if (rows.length === 0) return;
    const given = JSON.stringify(rows);
    const [taken] = await sql<{ locale: string; path: string }[]>(
      sharedContext,
      `select given.locale, given.path
       from jsonb_to_recordset(?::jsonb) as given(locale text, path text)
       join ${table} known on known.path = given.path and ${sameLanguage("known", "given")}
       where known.${owner} <> ? and known.deleted_at is null`,
      [given, id],
    );
    if (taken) {
      throw new MedusaError(
        MedusaError.Types.DUPLICATE_ERROR,
        `Another ${NAMES[kind]} (${taken.locale}) has the address "${taken.path}"`,
      );
    }
    await sql(
      sharedContext,
      `insert into ${table} (id, ${owner}, locale, path, seo_title, seo_description)
       select id, ?, locale, path, seo_title, seo_description from jsonb_to_recordset(?::jsonb)
         as given(id text, locale text, path text, seo_title text, seo_description text)
       on conflict (${owner}, locale) where deleted_at is null
       do update set path = excluded.path, seo_title = excluded.seo_title,
         seo_description = excluded.seo_description, updated_at = now()`,
      [id, given],
    );
  }

  /**
   * Add the texts that records lack in a language. When something else has the path, a number
   * follows it: `mug-2`.
   *
   * @param kind What they are.
   * @param wanted The texts. A record that already has some in this language keeps them.
   * @param sharedContext Medusa's transaction context.
   */
  @InjectTransactionManager()
  async complete(
    kind: CatalogKind,
    wanted: readonly TextWanted[],
    @MedusaContext() sharedContext: Context = {},
  ): Promise<void> {
    if (wanted.length === 0) return;
    const { table, owner, prefix } = TABLES[kind];
    await lockKey(sharedContext, `texts:${kind}`);
    const known = await sql<{ id: string; locale: string }[]>(
      sharedContext,
      `select ${owner} as id, locale from ${table} where ${owner} in (?) and deleted_at is null`,
      [[...new Set(wanted.map(({ id }) => id))]],
    );
    const done = new Set(known.map(keyOf));
    for (let number = 1; ; number += 1) {
      const missing = wanted.filter((one) => !done.has(keyOf(one)));
      if (missing.length === 0) return;
      const rows = missing.map(({ id, path, ...text }) => ({
        ...text,
        id: generateEntityId(undefined, prefix),
        owner: id,
        path: number === 1 ? path : `${path.slice(0, MAX_BASE).replace(/-$/, "")}-${number}`,
      }));
      const added = await sql<{ id: string; locale: string }[]>(
        sharedContext,
        `insert into ${table} (id, ${owner}, locale, path, seo_title, seo_description)
         select given.id, given.owner, given.locale, given.path, given.seo_title,
           given.seo_description
         from jsonb_to_recordset(?::jsonb) as given(id text, owner text, locale text, path text,
           seo_title text, seo_description text)
         where not exists (
           select 1 from ${table} known
           where known.path = given.path and ${sameLanguage("known", "given")}
             and known.${owner} <> given.owner and known.deleted_at is null
         )
         on conflict do nothing
         returning ${owner} as id, locale`,
        [JSON.stringify(rows)],
      );
      for (const row of added) done.add(keyOf(row));
    }
  }

  /**
   * Read the texts of products or categories.
   *
   * @param kind Which of them they are.
   * @param ids Their ids; all of them by default.
   * @param isWithDeleted Whether what was deleted is there too.
   * @param sharedContext Medusa's transaction context.
   * @returns The texts in every language. A record without any is not there.
   */
  @InjectTransactionManager()
  async read(
    kind: CatalogKind,
    ids?: readonly string[],
    isWithDeleted = false,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<CatalogTexts> {
    const { table, owner } = TABLES[kind];
    if (ids?.length === 0) return {};
    const rows = await sql<({ owner: string; locale: string } & CatalogText)[]>(
      sharedContext,
      `select ${owner} as owner, locale, path, seo_title, seo_description from ${table}
       where ${isWithDeleted ? "true" : "deleted_at is null"}
         ${ids ? `and ${owner} in (?)` : ""}
       order by ${owner}, locale`,
      ids ? [ids] : [],
    );
    const texts: CatalogTexts = {};
    for (const { owner: id, locale, ...text } of rows) (texts[id] ??= {})[locale] = text;
    return texts;
  }

  /**
   * Find what has a path.
   *
   * @param kind Products or categories.
   * @param path The path.
   * @param sharedContext Medusa's transaction context.
   * @returns The records, with the language in which it is theirs.
   */
  @InjectTransactionManager()
  async find(
    kind: CatalogKind,
    path: string,
    @MedusaContext() sharedContext: Context = {},
  ): Promise<{ id: string; locale: string }[]> {
    const { table, owner } = TABLES[kind];
    return sql(
      sharedContext,
      `select ${owner} as id, locale from ${table} where path = ? and deleted_at is null`,
      [path],
    );
  }

  /**
   * Free the addresses of what was deleted. The rows stay, as those of Medusa: a cache in front of
   * the store still has to forget these pages.
   *
   * @param kind What it was.
   * @param ids The records.
   */
  async forget(kind: CatalogKind, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    if (kind === "PRODUCT") {
      const rows = await this.listProductTexts({ product_id: ids }, { select: ["id"] });
      await this.softDeleteProductTexts(rows.map(({ id }) => id));
    } else {
      const rows = await this.listCategoryTexts({ category_id: ids }, { select: ["id"] });
      await this.softDeleteCategoryTexts(rows.map(({ id }) => id));
    }
  }
}

/** @param one A path. @returns What tells it from the others of the same kind. */
const keyOf = ({ id, locale }: { id: string; locale: string }): string => `${id} ${locale}`;

/**
 * Compare languages: `fr-BE` shows the paths of `fr` that it has no version of, so the same one
 * cannot lead to two things.
 *
 * @param a A table. @param b Another one. @returns The condition.
 */
const sameLanguage = (a: string, b: string): string =>
  `split_part(${a}.locale, '-', 1) = split_part(${b}.locale, '-', 1)`;

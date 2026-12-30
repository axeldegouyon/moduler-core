import type { StoreConfig } from "@moduler/contracts";
import { type CatalogKind, languageOf, ownLocales } from "../addresses/index.js";
import type { Addresses } from "../addresses/index.js";
import { anyOf, type Db, json } from "../platform/database.js";
import { invalid } from "../platform/errors.js";

/** The words of a product in a language. */
export interface ProductText {
  title: string | null;
  subtitle: string | null;
  description: string | null;
  attributes: Record<string, unknown>;
  path: string;
  seo_title: string | null;
  seo_description: string | null;
}
/** The words of a category in a language. */
export interface CategoryText {
  name: string | null;
  description: string | null;
  path: string;
  seo_title: string | null;
  seo_description: string | null;
}

/** What someone writes in a language: what is not given is kept, an empty text is deleted. */
export type TextInput<Text> = { [Field in keyof Text]?: Text[Field] | null };

/**
 * Get a field in a language. A country that has none uses the one of its language, then the one of
 * the main language of the store.
 *
 * @param texts The words by language.
 * @param field The field.
 * @param locale The language.
 * @param defaultLocale The main language of the store.
 * @returns It, or null when it is nowhere.
 */
export function textOf<Text extends object, Field extends keyof Text>(
  texts: Readonly<Record<string, Text>>,
  field: Field,
  locale: string,
  defaultLocale: string,
): Text[Field] | null {
  const order = [locale, languageOf(locale), defaultLocale, languageOf(defaultLocale)];
  for (const one of order) {
    const value = texts[one]?.[field];
    if (value !== null && value !== undefined && value !== "") return value;
  }
  return Object.values(texts).find((text) => text[field])?.[field] ?? null;
}

/**
 * Get what search engines show, when an operator wrote it. The words of another language would be
 * worse than none.
 *
 * @param texts The words by language.
 * @param locale The language.
 * @returns The title and the description, or null.
 */
export function seoOf(
  texts: Readonly<
    Record<string, { seo_title: string | null; seo_description: string | null } | undefined>
  >,
  locale: string,
): { title: string | null; description: string | null } | null {
  for (const text of [texts[locale], texts[languageOf(locale)]]) {
    if (text?.seo_title || text?.seo_description) {
      return { title: text.seo_title, description: text.seo_description };
    }
  }
  return null;
}

const FIELDS = {
  PRODUCT: ["title", "subtitle", "description", "seo_title", "seo_description"],
  CATEGORY: ["name", "description", "seo_title", "seo_description"],
} as const;

/** Reads and writes the words of the products and of the categories. */
export class CatalogTexts {
  /** @param deps The languages and the addresses. */
  constructor(
    private readonly deps: {
      addresses: Addresses;
      config: Pick<StoreConfig, "locales" | "preparing" | "defaultLocale">;
    },
  ) {}

  /**
   * Write the words of a product or of a category, and give it an address in each language.
   *
   * @param db The transaction.
   * @param kind What it is.
   * @param record Its id, and its name in the files.
   * @param input What someone wrote, by language.
   * @throws {StoreError} If the store does not have a language, or an address cannot be.
   */
  async save(
    db: Db,
    kind: CatalogKind,
    { id, handle }: { id: string; handle: string },
    input: Readonly<Record<string, TextInput<ProductText> | TextInput<CategoryText>>>,
  ): Promise<void> {
    const { addresses, config } = this.deps;
    const own = ownLocales(config);
    const unknown = Object.keys(input).filter(
      (locale) => !own.includes(locale) && !own.includes(languageOf(locale)),
    );
    if (unknown.length > 0) throw invalid(`The store has no language ${unknown.join(", ")}`);
    const known: ReadonlyMap<string, object> =
      kind === "PRODUCT" ? await readProductTexts(db, [id]) : await readCategoryTexts(db, [id]);
    const before = (known.get(id) ?? {}) as Readonly<Record<string, Record<string, unknown>>>;
    const locales = [...new Set([...own, ...Object.keys(before), ...Object.keys(input)])];
    const name = kind === "PRODUCT" ? "title" : "name";
    const after = locales.flatMap((locale) => {
      const given: Record<string, unknown> = input[locale] ?? {};
      const former = before[locale] ?? {};
      const text = Object.fromEntries(
        FIELDS[kind].map((field) => [
          field,
          (given[field] === undefined ? former[field] : given[field]) || null,
        ]),
      ) as Record<string, string | null>;
      const attributes = (given.attributes ?? former.attributes ?? {}) as Record<string, unknown>;
      const chosen = given.path as string | null | undefined;
      const isEmpty =
        !chosen && Object.values(text).every((one) => !one) && Object.keys(attributes).length === 0;
      // A country uses the texts of its language, so it needs none of its own.
      if (isEmpty && !own.includes(locale)) return [];
      return [{ locale, text, attributes, chosen, known: former.path as string | undefined }];
    });
    const titleIn = (locale: string) =>
      after.find((one) => one.locale === locale)?.text[name] ?? null;
    const languagePath = (locale: string) =>
      own.includes(locale) ? null : (before[languageOf(locale)]?.path as string | undefined);
    const paths = await addresses.choose(
      db,
      kind,
      id,
      after.map(({ locale, chosen, known }) => ({
        locale,
        // An empty one asks for a new one, made from the title.
        path: chosen || (chosen === "" ? null : (known ?? languagePath(locale) ?? null)),
        names: [
          titleIn(locale) ?? titleIn(languageOf(locale)),
          handle,
          titleIn(config.defaultLocale),
        ],
      })),
    );
    if (kind === "PRODUCT") {
      await db.deleteFrom("product_text").where("product_id", "=", id).execute();
      await db
        .insertInto("product_text")
        .values(
          after.map(({ locale, text, attributes }) => ({
            ...(text as Pick<ProductText, (typeof FIELDS.PRODUCT)[number]>),
            product_id: id,
            locale,
            path: paths[locale]!,
            attributes: json(attributes),
          })),
        )
        .execute();
    } else {
      await db.deleteFrom("category_text").where("category_id", "=", id).execute();
      await db
        .insertInto("category_text")
        .values(
          after.map(({ locale, text }) => ({
            ...(text as Pick<CategoryText, (typeof FIELDS.CATEGORY)[number]>),
            category_id: id,
            locale,
            path: paths[locale]!,
          })),
        )
        .execute();
    }
    const left = Object.entries(before).flatMap(([locale, { path }]) =>
      paths[locale] === path ? [] : [{ locale, path: path as string }],
    );
    await addresses.remember(db, kind, id, left);
  }
}

/** @param db The database. @param ids Products. @returns Their words by language, by id. */
export async function readProductTexts(
  db: Db,
  ids: readonly string[],
): Promise<Map<string, Record<string, ProductText>>> {
  const rows = await db
    .selectFrom("product_text")
    .selectAll()
    .where("product_id", "=", anyOf(ids))
    .execute();
  return byLocale(rows.map(({ product_id, ...row }) => ({ ...row, id: product_id })));
}

/** @param db The database. @param ids Categories; all of them by default. @returns Their words by language, by id. */
export async function readCategoryTexts(
  db: Db,
  ids?: readonly string[],
): Promise<Map<string, Record<string, CategoryText>>> {
  const rows = await db
    .selectFrom("category_text")
    .selectAll()
    .$if(Boolean(ids), (query) => query.where("category_id", "=", anyOf(ids!)))
    .execute();
  return byLocale(rows.map(({ category_id, ...row }) => ({ ...row, id: category_id })));
}

/** @param rows Words of several records. @returns Them by language, by id. */
function byLocale<Row extends { id: string; locale: string }>(
  rows: readonly Row[],
): Map<string, Record<string, Omit<Row, "id" | "locale">>> {
  const texts = new Map<string, Record<string, Omit<Row, "id" | "locale">>>();
  for (const { id, locale, ...text } of rows) {
    if (!texts.has(id)) texts.set(id, {});
    texts.get(id)![locale] = text;
  }
  return texts;
}

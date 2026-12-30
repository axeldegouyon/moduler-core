import {
  editedLocales,
  placeholdersIn,
  type StoreConfig,
  type ThemeContent,
  themeTexts,
  translationFor,
} from "@moduler/contracts";
import type { MediaLibrary, Picture } from "../media/index.js";
import { type Changes, touch } from "../platform/changes.js";
import { anyOf, type Db, lockKey } from "../platform/database.js";
import { invalid } from "../platform/errors.js";
import { PAGES } from "../tags/index.js";

interface Dependencies {
  db: Db;
  changes: Changes;
  media: Pick<MediaLibrary, "pictures">;
  config: Pick<StoreConfig, "locales" | "preparing">;
  /** What the theme of the store asks for. */
  content: ThemeContent;
}

/** What an operator changes in the shop. An empty value gives back what the theme shows. */
export interface ShopChanges {
  /** By language, then by name. */
  texts: Readonly<Record<string, Readonly<Record<string, string | null>>>>;
  /** The id of a picture of the library, by name. */
  pictures: Readonly<Record<string, string | null>>;
}

/** What the admin shows of the texts and the pictures of the shop. */
export interface ShopForm {
  locales: string[];
  texts: {
    name: string;
    /** What the text can show between braces. */
    values: string[];
    /** The words of the theme, by language. */
    defaults: Record<string, string>;
    /** The words of the store, for the languages where it has its own. */
    own: Record<string, string>;
  }[];
  pictures: { name: string; media_id: string | null }[];
  /** The pictures that are chosen, by id. */
  media: Record<string, Picture>;
}

/** The words and the pictures that the store shows instead of those of its theme. */
export class ShopTexts {
  /** @param deps The database, the pictures and the theme. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns Everything that the theme asks for, with what the store has. */
  async read(): Promise<ShopForm> {
    const { media, config, content } = this.deps;
    const { texts, pictures } = await this.#own();
    const locales = editedLocales(config);
    return {
      locales,
      texts: Object.entries(content.texts.en).map(([name, text]) => ({
        name,
        values: placeholdersIn(text),
        defaults: Object.fromEntries(
          locales.map((locale) => [locale, themeTexts(content, locale)[name] ?? text]),
        ),
        own: Object.fromEntries(
          texts.filter((row) => row.name === name).map((row) => [row.locale, row.text]),
        ),
      })),
      pictures: content.pictures.map((name) => ({
        name,
        media_id: pictures.find((row) => row.name === name)?.media_id ?? null,
      })),
      media: await media.pictures(pictures.map(({ media_id }) => media_id)),
    };
  }

  /**
   * Change texts and pictures, all of them or none. What is not named stays as it is.
   *
   * @param input The changes.
   * @param operatorId Who makes them.
   * @throws {StoreError} If one is not valid; the message names it.
   */
  async save(input: ShopChanges, operatorId: string): Promise<void> {
    this.#checkTexts(input.texts);
    await this.#checkPictures(input.pictures);
    await this.deps.changes.run(async (db) => {
      await lockKey(db, "shop");
      for (const [locale, words] of Object.entries(input.texts)) {
        await db
          .deleteFrom("shop_text")
          .where("locale", "=", locale)
          .where("name", "=", anyOf(Object.keys(words)))
          .execute();
        const kept = keptOf(words);
        if (kept.length === 0) continue;
        await db
          .insertInto("shop_text")
          .values(kept.map(([name, text]) => ({ name, locale, text, updated_by: operatorId })))
          .execute();
      }
      await db
        .deleteFrom("shop_picture")
        .where("name", "=", anyOf(Object.keys(input.pictures)))
        .execute();
      const chosen = keptOf(input.pictures);
      if (chosen.length > 0) {
        await db
          .insertInto("shop_picture")
          .values(chosen.map(([name, media_id]) => ({ name, media_id, updated_by: operatorId })))
          .execute();
      }
      touch(db, PAGES);
    });
  }

  /**
   * Give the storefront what the store has of its own.
   *
   * @param locale The language. `fr-BE` also uses what `fr` has.
   * @returns The texts and the pictures, by name.
   */
  async published(
    locale: string,
  ): Promise<{ texts: Record<string, string>; pictures: Record<string, Picture> }> {
    const { texts, pictures } = await this.#own();
    const found = await this.deps.media.pictures(pictures.map(({ media_id }) => media_id));
    const byName = Map.groupBy(texts, ({ name }) => name);
    return {
      texts: Object.fromEntries(
        [...byName].flatMap(([name, rows]) => {
          const words = Object.fromEntries(rows.map((row) => [row.locale, row.text]));
          const text = translationFor(words, locale);
          return text ? [[name, text]] : [];
        }),
      ),
      pictures: Object.fromEntries(
        pictures.flatMap(({ name, media_id }) =>
          found[media_id] ? [[name, found[media_id]]] : [],
        ),
      ),
    };
  }

  /** @returns What the store has of its own. */
  async #own() {
    const { db } = this.deps;
    const [texts, pictures] = await Promise.all([
      db.selectFrom("shop_text").select(["name", "locale", "text"]).execute(),
      db.selectFrom("shop_picture").select(["name", "media_id"]).execute(),
    ]);
    return { texts, pictures };
  }

  /** @param texts New texts. @throws {StoreError} If one could not be shown. */
  #checkTexts(texts: ShopChanges["texts"]): void {
    const { config, content } = this.deps;
    const known: Readonly<Record<string, string>> = content.texts.en;
    for (const [locale, words] of Object.entries(texts)) {
      if (!editedLocales(config).includes(locale)) {
        throw invalid(`The store has no language ${locale}`);
      }
      for (const [name, text] of Object.entries(words)) {
        if (!Object.hasOwn(known, name)) throw invalid(`The theme has no text ${name}`);
        const values = placeholdersIn(known[name]!);
        const unknown = placeholdersIn(text ?? "").find((value) => !values.includes(value));
        if (unknown) throw invalid(`${name} (${locale}) has no value {${unknown}}`);
      }
    }
  }

  /** @param pictures New pictures. @throws {StoreError} If one or its place does not exist. */
  async #checkPictures(pictures: ShopChanges["pictures"]): Promise<void> {
    const { content, media } = this.deps;
    const unknown = Object.keys(pictures).find((name) => !content.pictures.includes(name));
    if (unknown) throw invalid(`The theme has no picture ${unknown}`);
    const ids = keptOf(pictures).map(([, id]) => id);
    const found = await media.pictures(ids);
    const missing = ids.find((id) => !found[id]);
    if (missing) throw invalid(`The library has no picture ${missing}`);
  }
}

/** @param changes Changes by name. @returns Those that have a value. */
function keptOf(changes: Readonly<Record<string, string | null>>): [string, string][] {
  return Object.entries(changes).filter((entry): entry is [string, string] => Boolean(entry[1]));
}

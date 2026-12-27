import { MedusaError } from "@medusajs/framework/utils";
import {
  editedLocales,
  placeholdersIn,
  type StoreConfig,
  type ThemeContent,
  themeTexts,
  translationFor,
} from "@modulerjs/config";
import type ShopModuleService from "../../modules/shop/service";
import type { ShopChanges } from "../../modules/shop/service";
import type { MediaLibrary, Picture } from "../media/media-library";
import type { StorefrontCache } from "../store/storefront-cache";

const EVERY = { take: null as never };

interface Dependencies {
  store: ShopModuleService;
  media: Pick<MediaLibrary, "pictures">;
  storefrontCache: Pick<StorefrontCache, "expirePages">;
  config: Pick<StoreConfig, "locales" | "preparing">;
  /** What the theme of the store asks for. */
  content: ThemeContent;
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

/** The words and the pictures of the shop, which the operators change in the admin. */
export class ShopDesk {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns Everything that the theme asks for, with what the store has. */
  async read(): Promise<ShopForm> {
    const { store, media, config, content } = this.deps;
    const [rows, chosen] = await Promise.all([
      store.listShopTexts({}, EVERY),
      store.listShopPictures({}, EVERY),
    ]);
    return {
      locales: editedLocales(config),
      texts: Object.entries(content.texts.en).map(([name, text]) => ({
        name,
        values: placeholdersIn(text),
        defaults: Object.fromEntries(
          editedLocales(config).map((locale) => [
            locale,
            themeTexts(content, locale)[name] ?? text,
          ]),
        ),
        own: Object.fromEntries(
          rows.filter((row) => row.name === name).map((row) => [row.locale, row.text]),
        ),
      })),
      pictures: content.pictures.map((name) => ({
        name,
        media_id: chosen.find((row) => row.name === name)?.media_id ?? null,
      })),
      media: await media.pictures(chosen.map((row) => row.media_id)),
    };
  }

  /**
   * Change texts and pictures, all of them or none.
   *
   * @param changes The changes. An empty text gives back the one of the theme.
   * @param operatorId Who makes them.
   * @throws {MedusaError} If one is not valid; the message names it.
   */
  async save(changes: ShopChanges, operatorId: string): Promise<void> {
    const { store, storefrontCache } = this.deps;
    this.checkTexts(changes.texts);
    await this.checkPictures(changes.pictures);
    const texts = Object.fromEntries(
      Object.entries(changes.texts).map(([locale, words]) => [
        locale,
        Object.fromEntries(Object.entries(words).map(([name, text]) => [name, text || null])),
      ]),
    );
    await store.change({ ...changes, texts }, operatorId);
    await storefrontCache.expirePages();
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
    const { store, media } = this.deps;
    const [rows, chosen] = await Promise.all([
      store.listShopTexts({}, EVERY),
      store.listShopPictures({}, EVERY),
    ]);
    const byName: Record<string, Record<string, string>> = {};
    for (const { name, locale: language, text } of rows) (byName[name] ??= {})[language] = text;
    const found = await media.pictures(chosen.map((row) => row.media_id));
    return {
      texts: Object.fromEntries(
        Object.entries(byName).flatMap(([name, words]) => {
          const text = translationFor(words, locale);
          return text ? [[name, text]] : [];
        }),
      ),
      pictures: Object.fromEntries(
        chosen.flatMap(({ name, media_id }) => (found[media_id] ? [[name, found[media_id]]] : [])),
      ),
    };
  }

  /** @param texts New texts. @throws {MedusaError} If one could not be shown. */
  private checkTexts(texts: ShopChanges["texts"]): void {
    const { config, content } = this.deps;
    const known: Readonly<Record<string, string>> = content.texts.en;
    for (const [locale, words] of Object.entries(texts)) {
      if (!editedLocales(config).includes(locale))
        throw refusal(`The store has no language ${locale}`);
      for (const [name, text] of Object.entries(words)) {
        if (!Object.hasOwn(known, name)) throw refusal(`The theme has no text ${name}`);
        const values = placeholdersIn(known[name]!);
        const [unknown] = placeholdersIn(text ?? "").filter((value) => !values.includes(value));
        if (unknown) throw refusal(`${name} (${locale}) has no value {${unknown}}`);
      }
    }
  }

  /** @param pictures New pictures. @throws {MedusaError} If one or its place does not exist. */
  private async checkPictures(pictures: ShopChanges["pictures"]): Promise<void> {
    const { content, media } = this.deps;
    const unknown = Object.keys(pictures).find((name) => !content.pictures.includes(name));
    if (unknown) throw refusal(`The theme has no picture ${unknown}`);
    const ids = Object.values(pictures).filter((id) => id !== null);
    const found = await media.pictures(ids);
    const missing = ids.find((id) => !found[id]);
    if (missing) throw refusal(`The library has no picture ${missing}`);
  }
}

/** @param message What is wrong. @returns The error that the operator reads. */
function refusal(message: string): MedusaError {
  return new MedusaError(MedusaError.Types.INVALID_DATA, message);
}

import {
  type RequiredText,
  type Text,
  textsFor,
  type ThemeContent,
  themeTexts,
  translator,
} from "@moduler/contracts";
import { messagesFor } from "../i18n/index.js";
import { inLanguage, type Picture, type RawPicture } from "../pages/picture.js";
import type { ShopModule } from "../shop.js";
import type { ThemeTranslate } from "../theme/contract.js";
import type { Backend } from "./backend.js";
import { PAGES_TAG } from "./cache-tags.js";

/** What the store shows where its theme asks for something, in one language. */
export interface ShopContent<Key extends string = never> {
  t: ThemeTranslate<Key | RequiredText>;
  /** The pictures that an operator chose, by name. */
  pictures: Readonly<Record<string, Picture | undefined>>;
}

/**
 * Get the texts of the storefront and of the modules.
 *
 * @param locale The language.
 * @param modules The modules that are turned on.
 * @returns Them, by name. No module can replace a text of the storefront.
 */
export function shopTexts(
  locale: string,
  modules: readonly ShopModule[],
): Readonly<Record<string, Text>> {
  const own = modules.map(({ entry }) => entry.texts && textsFor(entry.texts, locale));
  return Object.assign({}, ...own, messagesFor(locale)) as Readonly<Record<string, Text>>;
}

/**
 * Read the texts and the pictures of the shop: what the operators wrote in the admin, then what
 * the theme gives.
 *
 * @param backend The backend.
 * @param locale The language.
 * @param content What the theme asks for.
 * @param modules The modules that are turned on.
 * @returns The pictures, and the function that writes a text of the theme, of this package or of a module.
 */
export async function readShopContent<Key extends string>(
  backend: Pick<Backend, "call">,
  locale: string,
  content: ThemeContent<Key>,
  modules: readonly ShopModule[] = [],
): Promise<ShopContent<Key>> {
  const own = await backend.call<{
    texts: Record<string, string>;
    pictures: Record<string, RawPicture>;
  }>("/store/shop", { query: { locale }, cacheTags: [PAGES_TAG] });
  const texts: Readonly<Record<string, Text>> = {
    ...shopTexts(locale, modules),
    ...themeTexts(content, locale),
    ...own.texts,
  };
  return {
    t: translator(texts, locale),
    pictures: Object.fromEntries(
      Object.entries(own.pictures).map(([name, picture]) => [name, inLanguage(picture, locale)]),
    ),
  };
}

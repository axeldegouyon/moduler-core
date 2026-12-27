import { type RequiredText, type ThemeContent, themeTexts } from "@modulerjs/config";
import { type Text, translator } from "@modulerjs/languages";
import { messagesFor } from "@modulerjs/languages/interface";
import { inLanguage, type Picture, type RawPicture } from "../pages/picture.js";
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
 * Read the texts and the pictures of the shop: what the operators wrote in the admin, then what
 * the theme gives.
 *
 * @param backend The backend.
 * @param locale The language.
 * @param content What the theme asks for.
 * @returns The pictures, and the function that writes a text of the theme or of this package.
 */
export async function readShopContent<Key extends string>(
  backend: Pick<Backend, "call">,
  locale: string,
  content: ThemeContent<Key>,
): Promise<ShopContent<Key>> {
  const own = await backend.call<{
    texts: Record<string, string>;
    pictures: Record<string, RawPicture>;
  }>("/store/moduler/shop", { query: { locale }, cacheTags: [PAGES_TAG] });
  const texts: Readonly<Record<string, Text>> = {
    ...messagesFor(locale),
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

import { de } from "./languages/de/interface.js";
import { en } from "./languages/en/interface.js";
import { es } from "./languages/es/interface.js";
import { fr } from "./languages/fr/interface.js";
import { languageOf, type Text } from "./text.js";

/** The name of a text of the storefront. */
export type MessageKey = keyof typeof en;

/** Every text of the storefront, in one language. */
export type Messages = Readonly<Record<MessageKey, Text>>;

/** The languages of the storefront. */
export const INTERFACES: Readonly<Record<string, Messages>> = { en, fr, es, de };

/** The languages that a store can speak. */
export const LANGUAGES: readonly string[] = Object.keys(INTERFACES);

/**
 * Get the texts of a locale.
 *
 * @param locale The locale, for example `fr-BE`.
 * @returns Every text; in English for a language that Moduler does not have.
 */
export function messagesFor(locale: string): Messages {
  return INTERFACES[languageOf(locale)] ?? en;
}

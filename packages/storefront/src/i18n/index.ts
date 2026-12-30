import { type Text, textsFor } from "@moduler/contracts/browser";
import { de } from "./de.js";
import { en } from "./en.js";
import { es } from "./es.js";
import { fr } from "./fr.js";

/** The name of a text of the storefront itself. A module adds its own. */
export type MessageKey = keyof typeof en;

/** Texts of the shop, in one language. */
export type Messages = Readonly<Record<MessageKey, Text>>;

/** The texts of the storefront itself, by language. */
export const SHOP = { en, fr, es, de };

/**
 * Get the texts of a locale.
 *
 * @param locale The locale, for example `fr-BE`.
 * @returns Every text; in English for a language that Moduler does not have.
 */
export const messagesFor = (locale: string): Messages => textsFor<Messages>(SHOP, locale);

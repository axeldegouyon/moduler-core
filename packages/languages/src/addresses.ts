import { isPath } from "@moduler/config/browser";
import { de } from "./languages/de/addresses.js";
import { en, type SectionWords } from "./languages/en/addresses.js";
import { es } from "./languages/es/addresses.js";
import { fr } from "./languages/fr/addresses.js";
import { languageOf } from "./text.js";

export type { SectionWords } from "./languages/en/addresses.js";

/**
 * A part of the store whose items have their own list of addresses. The code of the storefront
 * writes it like this in every language: `/products/tasse` is shown as `/produits/tasse`.
 */
export type Section = keyof SectionWords;

/** The words of the sections, by language. */
export const SECTION_WORDS: Readonly<Record<string, SectionWords>> = { en, fr, es, de };

/** The languages of a store, as its addresses need them. */
export interface StoreLanguages {
  /** Its addresses have no folder; those of the others start with their locale. */
  defaultLocale: string;
  locales: readonly string[];
}

/** The first words of the addresses that the storefront itself uses, besides its sections. */
const ROUTES: ReadonlySet<string> = new Set([
  "account",
  "affiliates",
  "api",
  "bundles",
  "cart",
  "checkout",
  "images",
  "order-confirmed",
  "order-status",
  "privacy-request",
  "r",
  "review",
  "static",
  "subscription",
  "theme",
  "withdrawal",
]);
/** Also the languages that Moduler does not speak yet, or a new one could hide a page. */
const LOCALE = /^[a-z]{2}(-[a-z]{2})?$/;

/**
 * Tell whether a page may live at the first level of the addresses.
 *
 * @param path Its address without the language, for example `our-story`.
 * @returns False for what is no path, a route of the store, a language, or the word of a section in
 *   any language.
 */
export function isPagePath(path: string): boolean {
  return isPath(path) && !ROUTES.has(path) && !LOCALE.test(path) && !sectionOf(path);
}

/**
 * Write the address that visitors see.
 *
 * @param store The languages of the store.
 * @param locale The language of the page.
 * @param path The address as the code writes it, such as `/products/tasse` or `/cart?step=2`.
 * @returns The address, such as `/produits/tasse`, or `/fr/produits/tasse` when French is not the
 *   main language.
 */
export function publicPath(
  { defaultLocale }: Pick<StoreLanguages, "defaultLocale">,
  locale: string,
  path: string,
): string {
  const [, word = "", rest = ""] = /^\/([^/?#]*)(.*)$/s.exec(path) ?? [];
  const own = isSection(word) ? wordsOf(locale)[word] : word;
  const folder = locale === defaultLocale ? "" : `/${locale}`;
  const start = own ? `${folder}/${own}` : folder;
  return `${start || "/"}${rest}`;
}

/**
 * Read an address that a visitor opens. Write it again with `publicPath`: when it differs, the
 * visitor used another way to say it, such as `/fr/products/tasse`.
 *
 * @param store The languages of the store.
 * @param pathname The address, without what follows `?`.
 * @returns The language of the page, and its address as the code writes it. An address without a
 *   folder, whose section is the word of another language of the store, is in this language: it was
 *   the main one when the address was given.
 */
export function readAddress(
  { defaultLocale, locales }: StoreLanguages,
  pathname: string,
): { locale: string; path: string } {
  // Without its empty parts, nothing that is read can become the address of another site.
  const [first = "", ...others] = pathname.split("/").filter(Boolean);
  const isNamed = locales.includes(first);
  const [word = "", ...rest] = isNamed ? others : [first, ...others];
  const speaking = [defaultLocale, ...locales].find((locale) => sectionOf(word, locale));
  const locale = isNamed ? first : (speaking ?? defaultLocale);
  const section = sectionOf(word, locale) ?? sectionOf(word);
  return { locale, path: `/${[section ?? word, ...rest].join("/")}` };
}

/** @param locale A locale. @returns The words of its sections; in English when Moduler lacks it. */
const wordsOf = (locale: string): SectionWords => SECTION_WORDS[languageOf(locale)] ?? en;

/** @param word A word. @returns Whether the code names a section like this. */
const isSection = (word: string): word is Section => Object.hasOwn(en, word);

/** @param word A word. @param locale Its language; any by default. @returns The section it names. */
function sectionOf(word: string, locale?: string): Section | undefined {
  const languages = locale ? [wordsOf(locale)] : Object.values(SECTION_WORDS);
  for (const words of languages) {
    const named = Object.entries(words).find(([, own]) => own === word);
    if (named) return named[0] as Section;
  }
  return undefined;
}

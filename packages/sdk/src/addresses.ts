import { isPath } from "./path.js";
import { languageOf } from "./text.js";

/** The word of an address in each language, such as `{ fr: "produits" }`; the same one by default. */
export type AddressWords = Readonly<Record<string, string>>;

/**
 * The first words of the addresses of some pages, as the code writes them, with those that
 * visitors read: `/products/tasse` is shown as `/produits/tasse`.
 */
export type Sections = Readonly<Record<string, AddressWords>>;

/** Those of the pages that every store has. A module declares its own in its definition. */
export const CORE_SECTIONS: Sections = {
  products: { fr: "produits", es: "productos", de: "produkte" },
  categories: { es: "categorias", de: "kategorien" },
  article: { es: "articulo", de: "artikel" },
  ...Object.fromEntries(
    [
      "account",
      "api",
      "bundles",
      "cart",
      "checkout",
      "images",
      "order-confirmed",
      "order-status",
      "privacy-request",
      "static",
      "theme",
      "withdrawal",
    ].map((word) => [word, {}]),
  ),
};

/** What the addresses of a store depend on. Its config has all of it. */
export interface StoreAddresses {
  /** Its addresses have no folder; those of the others start with their locale. */
  defaultLocale: string;
  locales: readonly string[];
  /** The modules that are turned on, which have pages too. */
  modules?: readonly { addresses: Sections }[];
}

/** Also the languages that Moduler does not speak yet, or a new one could hide a page. */
const LOCALE = /^[a-z]{2}(-[a-z]{2})?$/;

/**
 * Tell whether a page may live at the first level of the addresses.
 *
 * @param path Its address without the language, for example `our-story`.
 * @param modules The modules of the store, whose pages come first.
 * @returns False for what is no path, a language, or the word of a section in any language.
 */
export function isPagePath(path: string, modules: StoreAddresses["modules"] = []): boolean {
  return isPath(path) && !LOCALE.test(path) && !sectionOf({ modules }, path);
}

/**
 * Write the address that visitors see.
 *
 * @param store The languages and the modules of the store.
 * @param locale The language of the page.
 * @param path The address as the code writes it, such as `/products/tasse` or `/cart?step=2`.
 * @returns The address, such as `/produits/tasse`, or `/fr/produits/tasse` when French is not the
 *   main language.
 */
export function publicPath(
  store: Pick<StoreAddresses, "defaultLocale" | "modules">,
  locale: string,
  path: string,
): string {
  const [, word = "", rest = ""] = /^\/([^/?#]*)(.*)$/s.exec(path) ?? [];
  const own = sectionsOf(store).find((sections) => Object.hasOwn(sections, word))?.[word];
  const shown = own?.[languageOf(locale)] ?? word;
  const folder = locale === store.defaultLocale ? "" : `/${locale}`;
  const start = shown ? `${folder}/${shown}` : folder;
  return `${start || "/"}${rest}`;
}

/**
 * Read an address that a visitor opens. Write it again with `publicPath`: when it differs, the
 * visitor used another way to say it, such as `/fr/products/tasse`.
 *
 * @param store The languages and the modules of the store.
 * @param pathname The address, without what follows `?`.
 * @returns The language of the page, and its address as the code writes it. An address without a
 *   folder, whose section is the word of another language of the store, is in this language: it was
 *   the main one when the address was given.
 */
export function readAddress(
  store: StoreAddresses,
  pathname: string,
): { locale: string; path: string } {
  const { defaultLocale, locales } = store;
  // Without its empty parts, nothing that is read can become the address of another site.
  const [first = "", ...others] = pathname.split("/").filter(Boolean);
  const isNamed = locales.includes(first);
  const [word = "", ...rest] = isNamed ? others : [first, ...others];
  const speaking = [defaultLocale, ...locales].find((locale) => sectionOf(store, word, locale));
  const locale = isNamed ? first : (speaking ?? defaultLocale);
  const section = sectionOf(store, word, locale) ?? sectionOf(store, word);
  return { locale, path: `/${[section ?? word, ...rest].join("/")}` };
}

/** @param store A store. @returns The sections of its pages. */
const sectionsOf = ({ modules = [] }: Pick<StoreAddresses, "modules">): Sections[] => [
  CORE_SECTIONS,
  ...modules.map(({ addresses }) => addresses),
];

/** @param store A store. @param word A word. @param locale Its language; any by default. @returns The section it names. */
function sectionOf(
  store: Pick<StoreAddresses, "modules">,
  word: string,
  locale?: string,
): string | undefined {
  const names = (section: string, words: AddressWords) =>
    locale
      ? (words[languageOf(locale)] ?? section) === word
      : section === word || Object.values(words).includes(word);
  for (const sections of sectionsOf(store)) {
    const named = Object.entries(sections).find(([section, words]) => names(section, words));
    if (named) return named[0];
  }
  return undefined;
}

import { translationFor } from "./catalog.js";

/** The texts that the shop itself needs, for search engines, whatever its theme. */
export const REQUIRED_TEXTS = [
  "home.title",
  "home.description",
  "articles.title",
  "articles.description",
] as const;
export type RequiredText = (typeof REQUIRED_TEXTS)[number];

/** The language that every theme has, for the languages it does not have. */
const FALLBACK = "en";

/** What a theme asks the store for: the words and the pictures an operator changes in the admin. */
export interface ThemeContent<Key extends string = string> {
  /** By language, what the shop shows until the store writes its own. English is required. */
  texts: Readonly<Record<string, Readonly<Record<Key | RequiredText, string>>>> &
    Readonly<Record<typeof FALLBACK, Readonly<Record<Key | RequiredText, string>>>>;
  /** The names of the pictures, such as `home.hero`. */
  pictures: readonly string[];
}

/** A value in a text, such as `{days}`. */
const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Get the texts of a theme in a locale.
 *
 * @param content What the theme asks for.
 * @param locale The locale, for example `fr-BE`.
 * @returns The texts; in English for a language that the theme does not have.
 */
export function themeTexts<Key extends string>(
  content: ThemeContent<Key>,
  locale: string,
): Readonly<Record<Key | RequiredText, string>> {
  return translationFor(content.texts, locale) ?? content.texts[FALLBACK];
}

/**
 * List the values that a text shows.
 *
 * @param text The text.
 * @returns The names between braces, once each.
 */
export function placeholdersIn(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map(([, name]) => name!))];
}

/**
 * Find what is wrong in what a theme asks for.
 *
 * @param content What the theme asks for.
 * @returns One line per problem: a text that is missing or empty in a language, or that shows
 *   other values than in English.
 */
export function themeContentProblems(content: ThemeContent): string[] {
  const english: Readonly<Record<string, string>> = content.texts[FALLBACK] ?? {};
  const keys = new Set<string>([...REQUIRED_TEXTS, ...Object.keys(english)]);
  return Object.entries<Readonly<Record<string, string>>>(content.texts).flatMap(
    ([language, texts]) => [
      ...[...keys].flatMap((key) => {
        const text = texts[key]?.trim();
        if (!text) return [`${language}: "${key}" has no text`];
        const values = placeholdersIn(text).sort().join();
        const wanted = placeholdersIn(english[key] ?? "")
          .sort()
          .join();
        return values === wanted ? [] : [`${language}: "${key}" must show {${wanted}}`];
      }),
      ...Object.keys(texts)
        .filter((key) => !keys.has(key))
        .map((key) => `${language}: "${key}" is not a text in English`),
    ],
  );
}

/** A text whose words change with a number, for example `1 item` and `3 items`. */
export interface PluralText {
  /** The placeholder that holds the number. */
  readonly by: string;
  readonly zero?: string;
  readonly one?: string;
  readonly two?: string;
  readonly few?: string;
  readonly many?: string;
  /** Used for every number whose own form is missing. */
  readonly other: string;
}

/** A text, with `{name}` where a value goes. */
export type Text = string | PluralText;

/** The values of the placeholders of a text. */
export type TextValues = Readonly<Record<string, string | number>>;

/** Writes one of the texts of a language. */
export type Translate<Key extends string = string> = (key: Key, values?: TextValues) => string;

/** The same texts as in English, in another language, whose plurals may have other forms. */
export type TextsLike<English> = {
  readonly [Key in keyof English]: English[Key] extends { by: string } ? Text : English[Key];
};

/**
 * What an owner says, by language: the core, the storefront, the admin or a module. English has
 * everything; another language may lack some of it.
 */
export type ByLanguage<Texts extends object> = Readonly<{ en: Texts }> &
  Readonly<Record<string, Partial<TextsLike<Texts>>>>;

/**
 * Get what an owner says in a language.
 *
 * @param languages What it says, by language.
 * @param locale A locale, for example `fr-BE`.
 * @returns All of it. What the language lacks is in English, one text at a time.
 */
export function textsFor<Texts extends object>(
  languages: ByLanguage<Texts>,
  locale: string,
): TextsLike<Texts> {
  return { ...languages.en, ...languages[languageOf(locale)] } as TextsLike<Texts>;
}

/** A `{name}` placeholder. */
export const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Get the function that writes the texts of a language.
 *
 * @param texts The texts.
 * @param locale Their locale, whose rules choose the form of a plural.
 * @returns A function that fills the placeholders of a text. One without a value stays visible.
 */
export function translator<Key extends string>(
  texts: Readonly<Record<Key, Text>>,
  locale: string,
): Translate<Key> {
  const plurals = new Intl.PluralRules(locale);
  return (key, values = {}) => {
    const text = texts[key];
    const words =
      typeof text === "string"
        ? text
        : (text[plurals.select(Number(values[text.by]))] ?? text.other);
    return words.replace(PLACEHOLDER, (placeholder, name: string) =>
      String(values[name] ?? placeholder),
    );
  };
}

/** @param locale A locale, such as `fr-BE`. @returns Its language, `fr`. */
export function languageOf(locale: string): string {
  return locale.split("-")[0]!.toLowerCase();
}

/** The languages written from right to left; not every browser can tell. */
const RIGHT_TO_LEFT = new Set(["ar", "dv", "fa", "he", "ps", "ur", "yi"]);

/** @param locale A locale. @returns The value of the `dir` attribute of a page in this locale. */
export function directionOf(locale: string): "ltr" | "rtl" {
  return RIGHT_TO_LEFT.has(languageOf(locale)) ? "rtl" : "ltr";
}

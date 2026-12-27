import type { PageRole } from "@modulerjs/config";
import { de } from "./languages/de/pages.js";
import { en } from "./languages/en/pages.js";
import { es } from "./languages/es/pages.js";
import { fr } from "./languages/fr/pages.js";
import { languageOf } from "./text.js";

/** The words of a page to start from, in one language. */
export interface SamplePage {
  title: string;
  description: string;
  /** Markdown, with `{{settings}}` and `{{products:…}}`. */
  content: string;
}

/** The name of a sample page: what the store uses it for, or `about`. */
export type SamplePageName = PageRole | "about";
export type SamplePages = Readonly<Record<SamplePageName, SamplePage>>;

/** The pages a new store starts from. Each one must be completed before it is published. */
export const SAMPLE_PAGES: Readonly<Record<string, SamplePages>> = { en, fr, es, de };

/**
 * Get a page to start from.
 *
 * @param name The page.
 * @param locale The locale, for example `fr-BE`.
 * @returns Its words, or null when Moduler does not have this language.
 */
export function samplePage(name: SamplePageName, locale: string): SamplePage | null {
  return SAMPLE_PAGES[languageOf(locale)]?.[name] ?? null;
}

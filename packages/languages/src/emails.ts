import type { DefaultEmailName } from "@modulerjs/config";
import { de } from "./languages/de/emails.js";
import { en } from "./languages/en/emails.js";
import { es } from "./languages/es/emails.js";
import { fr } from "./languages/fr/emails.js";
import { languageOf } from "./text.js";

/**
 * The words of an email. `{name}` shows one of its values: `EMAIL_MODELS` of `@modulerjs/config`
 * lists them, with those that can be missing. A paragraph that lacks a value is left out.
 */
export interface EmailCopy {
  subject: string;
  /** Its paragraphs: plain text, with `**bold**`, `*italic*`, `[links](https://…)` and lists. */
  text: readonly string[];
  /** Label of the button, for an email with a link. */
  action?: string;
}

/** The emails of one language; a campaign with several steps has one text per step. */
export type EmailCopies = Readonly<Record<DefaultEmailName, EmailCopy | readonly EmailCopy[]>> & {
  readonly labels: { readonly withdraw: string; readonly unsubscribe: string };
};

/** The languages of the emails. */
export const EMAILS: Readonly<Record<string, EmailCopies>> = { en, fr, es, de };

/** The words of a store's emails, by language; they replace the default ones. */
export type CustomEmailCopies = Readonly<Record<string, Partial<EmailCopies>>>;

/**
 * Get the words of the emails in a language. English is used for a language that has none.
 *
 * @param locale The language.
 * @param custom The store's own words.
 * @returns The words.
 */
export function copiesFor(locale: string, custom: CustomEmailCopies = {}): EmailCopies {
  const language = languageOf(locale);
  return { ...(EMAILS[language] ?? en), ...(custom[locale] ?? custom[language]) } as EmailCopies;
}

/** A `{name}` placeholder. */
export const PLACEHOLDER = /\{(\w+)\}/g;

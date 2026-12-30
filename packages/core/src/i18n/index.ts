import { type ByLanguage, languageOf, textsFor } from "@moduler/contracts";
import { alerts as deAlerts } from "./de/alerts.js";
import { documents as deDocuments } from "./de/documents.js";
import { emails as deEmails, labels as deLabels } from "./de/emails.js";
import { pages as dePages } from "./de/pages.js";
import { alerts as enAlerts } from "./en/alerts.js";
import { documents as enDocuments } from "./en/documents.js";
import { emails as enEmails, labels as enLabels } from "./en/emails.js";
import { pages as enPages } from "./en/pages.js";
import { alerts as esAlerts } from "./es/alerts.js";
import { documents as esDocuments } from "./es/documents.js";
import { emails as esEmails, labels as esLabels } from "./es/emails.js";
import { pages as esPages } from "./es/pages.js";
import { alerts as frAlerts } from "./fr/alerts.js";
import { documents as frDocuments } from "./fr/documents.js";
import { emails as frEmails, labels as frLabels } from "./fr/emails.js";
import { pages as frPages } from "./fr/pages.js";

/** What the operators are alerted about, by language. */
export const ALERTS = { en: enAlerts, fr: frAlerts, es: esAlerts, de: deAlerts };

/** An alert of the core. */
export type AlertName = keyof typeof enAlerts extends infer Key
  ? Key extends `${infer Name}.title`
    ? Name
    : never
  : never;

/** The emails of the core, by language. */
export const EMAILS = { en: enEmails, fr: frEmails, es: esEmails, de: deEmails };

/** What is written around the emails, by language. */
export const EMAIL_LABELS = { en: enLabels, fr: frLabels, es: esLabels, de: deLabels };

/** The words of a PDF document, by key. */
export type DocumentTexts = typeof enDocuments;
/** The invoices, the credit notes and the packing slips, by language. */
export const DOCUMENTS: ByLanguage<DocumentTexts> = {
  en: enDocuments,
  fr: frDocuments,
  es: esDocuments,
  de: deDocuments,
};

/** The name of a page to start from: what the store uses it for, or `about`. */
export type SamplePageName = keyof typeof enPages;
/** The pages that a new store starts from. Each one must be completed before it is published. */
export const SAMPLE_PAGES = { en: enPages, fr: frPages, es: esPages, de: dePages };

/** The languages that a store can speak. */
export const LANGUAGES: readonly string[] = Object.keys(EMAILS);

/** @param locale A language. @returns The words of the documents in it. */
export const documentTextsFor = (locale: string): DocumentTexts => textsFor(DOCUMENTS, locale);

/**
 * Get a page to start from.
 *
 * @param name The page.
 * @param locale The locale, for example `fr-BE`.
 * @returns Its words, or null when Moduler does not have this language: a law is not translated by
 *   itself.
 */
export function samplePage(name: SamplePageName, locale: string) {
  const pages: Readonly<Record<string, typeof enPages>> = SAMPLE_PAGES;
  return pages[languageOf(locale)]?.[name] ?? null;
}

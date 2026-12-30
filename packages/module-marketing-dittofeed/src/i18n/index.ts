import * as de from "./de.ts";
import * as en from "./en.ts";
import * as es from "./es.ts";
import * as fr from "./fr.ts";

/** The first emails of the campaigns, by language. */
export const CAMPAIGNS = { en: en.campaigns, fr: fr.campaigns, es: es.campaigns, de: de.campaigns };
/** What the admin shows, by language. */
export const ADMIN = { en: en.admin, fr: fr.admin, es: es.admin, de: de.admin };
/** What every campaign ends with, by language. */
export const LABELS = { en: en.labels, fr: fr.labels, es: es.labels, de: de.labels };

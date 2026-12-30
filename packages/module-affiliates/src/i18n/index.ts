import * as de from "./de.ts";
import * as en from "./en.ts";
import * as es from "./es.ts";
import * as fr from "./fr.ts";

/** What the admin shows, by language. */
export const ADMIN = { en: en.admin, fr: fr.admin, es: es.admin, de: de.admin };
/** What the shop shows, by language. */
export const SHOP = { en: en.shop, fr: fr.shop, es: es.shop, de: de.shop };
/** What the operators are alerted about, by language. */
export const ALERTS = { en: en.alerts, fr: fr.alerts, es: es.alerts, de: de.alerts };
/** The emails, before an operator changes them, by language. */
export const EMAILS = { en: en.emails, fr: fr.emails, es: es.emails, de: de.emails };
/** What the store adds to its own pages, once the module is on, by language. */
export const PAGES = { en: en.pages, fr: fr.pages, es: es.pages, de: de.pages };

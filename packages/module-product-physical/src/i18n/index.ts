import * as de from "./de.ts";
import * as en from "./en.ts";
import * as es from "./es.ts";
import * as fr from "./fr.ts";

/** What the operators are alerted about, by language. */
export const ALERTS = { en: en.alerts, fr: fr.alerts, es: es.alerts, de: de.alerts };
/** The words of the packing slip, by language. */
export const DOCUMENTS = { en: en.documents, fr: fr.documents, es: es.documents, de: de.documents };
/** What the admin shows, by language. */
export const ADMIN = { en: en.admin, fr: fr.admin, es: es.admin, de: de.admin };

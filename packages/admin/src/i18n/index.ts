import { admin as de } from "./de";
import { admin as en } from "./en";
import { admin as es } from "./es";
import { admin as fr } from "./fr";

/** The name of a text of the admin itself. A module adds its own. */
export type AdminTextKey = keyof typeof en;

/** The texts of the admin itself, by language. */
export const ADMIN = { en, fr, es, de };

/** The languages of the admin. */
export const LANGUAGES: readonly string[] = Object.keys(ADMIN);

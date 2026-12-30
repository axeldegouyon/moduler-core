import { type Text, textsFor, type Translate, translator } from "@moduler/contracts/browser";
import { useMemo } from "react";
import { ADMIN, type AdminTextKey } from "../i18n";
import { installedModules } from "../modules";
import { useLanguage } from "./language";

/** What writes the texts and the values of a page. */
export type Texts = ReturnType<typeof textsIn>;

/**
 * Write the texts of a page in the language of the operator.
 *
 * @template Own The names of the texts of a module, for its own pages.
 * @returns What writes them, and the values in them.
 */
export function useText<Own extends string = never>() {
  const { language } = useLanguage();
  const texts = useMemo(() => textsIn(language), [language]);
  return texts as Omit<Texts, "t"> & { t: Translate<AdminTextKey | Own> };
}

/** @param language A language of the admin. @returns Its texts, and what writes values in it. */
export function textsIn(language: string) {
  const own = installedModules().map(({ entry }) => entry.texts && textsFor(entry.texts, language));
  const texts = Object.assign({}, ...own, textsFor(ADMIN, language)) as typeof ADMIN.en;
  const t = translator<AdminTextKey>(texts, language);
  return {
    t,

    /** @param key What could be the name of a text. @returns Whether there is one. */
    has: (key: string): key is AdminTextKey => key in texts,

    /**
     * Read a text that a module gives about itself.
     *
     * @param folder The folder of the module.
     * @param key The name of the text, such as `setting.clientId`.
     * @returns It, or null when the module has none.
     */
    ownText(folder: string | null, key: string): string | null {
      const texts = installedModules().find((one) => one.folder === folder)?.entry.texts;
      const all: Readonly<Record<string, Text>> = texts ? textsFor(texts, language) : {};
      return Object.hasOwn(all, key) ? translator(all, language)(key) : null;
    },

    /** @param code A code such as `IN_MANUAL_QUEUE`. @returns Its text; its own words without one. */
    words(code: string): string {
      const key = `code.${code}` as AdminTextKey;
      if (key in texts) return t(key);
      const text = code.replaceAll("_", " ").toLowerCase();
      return text.charAt(0).toUpperCase() + text.slice(1);
    },

    /** @param amount An amount. @param currency Its currency. @returns It as the operator reads it. */
    money(amount: number | null, currency: string): string {
      if (amount === null) return "–";
      return new Intl.NumberFormat(language, { style: "currency", currency }).format(amount);
    },

    /** @param value A moment, or nothing. @returns The day and the time. */
    dateTime(value: string | null | undefined): string {
      if (!value) return "–";
      return new Date(value).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
    },

    /** @param value A day such as `2026-12-29`, or nothing. @returns It as the operator reads it. */
    day(value: string | null | undefined): string {
      if (!value) return "–";
      const day = new Date(`${value}T00:00:00Z`);
      return day.toLocaleDateString(language, { dateStyle: "medium", timeZone: "UTC" });
    },

    /**
     * Name a country, a language or a currency.
     *
     * @param type What is named.
     * @param code Its code.
     * @returns The name, or the code when it has none.
     */
    nameOf(type: "region" | "language" | "currency", code: string): string {
      try {
        const names = new Intl.DisplayNames(language, { type });
        return names.of(type === "language" ? code : code.toUpperCase()) ?? code;
      } catch {
        return code;
      }
    },
  };
}

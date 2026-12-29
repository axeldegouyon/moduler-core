import { translator } from "@moduler/languages";
import { type AdminTextKey, adminTextsFor } from "@moduler/languages/admin";
import { useMemo } from "react";
import { useLanguage } from "./language";

/** What writes the texts and the values of a page. */
export type Texts = ReturnType<typeof textsIn>;

/** @returns The texts in the language of the operator, and what writes values in it. */
export function useText(): Texts {
  const { language } = useLanguage();
  return useMemo(() => textsIn(language), [language]);
}

/** @param language A language of the admin. @returns Its texts, and what writes values in it. */
export function textsIn(language: string) {
  const texts = adminTextsFor(language);
  const t = translator<AdminTextKey>(texts, language);
  return {
    t,

    /** @param key What could be the name of a text. @returns Whether there is one. */
    has: (key: string): key is AdminTextKey => key in texts,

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

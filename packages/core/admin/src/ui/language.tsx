import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { ADMIN_TEXTS } from "@moduler/languages/admin";

const KEPT = "moduler.language";

/** The languages of the admin. */
export const LANGUAGES = Object.keys(ADMIN_TEXTS);

/** @returns The language that the operator chose here, or the first one of their browser that exists. */
function firstLanguage(): string {
  const wanted = [localStorage.getItem(KEPT), ...navigator.languages];
  const known = wanted.map((one) => one?.slice(0, 2).toLowerCase());
  return known.find((one) => one && LANGUAGES.includes(one)) ?? "en";
}

let current = firstLanguage();

/** @returns The language of the moment, for what is not a component. */
export const currentLanguage = (): string => current;

const LanguageContext = createContext<{ language: string; choose: (language: string) => void }>({
  language: current,
  choose: () => undefined,
});

/** Gives the language of the operator to the pages. The browser remembers it. */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(current);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const choose = (next: string) => {
    localStorage.setItem(KEPT, next);
    current = next;
    setLanguage(next);
  };
  return <LanguageContext value={{ language, choose }}>{children}</LanguageContext>;
}

/** @returns The language of the operator, and what changes it. */
export const useLanguage = () => useContext(LanguageContext);

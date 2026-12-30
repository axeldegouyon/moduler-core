import type { ReactNode } from "react";
import { LANGUAGES, Select, useLanguage, useText } from "../ui";

/** The page of whoever is not in the admin yet. */
export function Front(props: { title: string; intro?: string; children: ReactNode }) {
  const { t, nameOf } = useText();
  const { language, choose } = useLanguage();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <title>{`${props.title} · Moduler`}</title>
      <div className="bg-surface flex w-full max-w-sm flex-col gap-5 rounded-xl border p-6 shadow-sm">
        <div className="flex flex-col gap-1">
          <h1 className="text-lg font-semibold">{props.title}</h1>
          {props.intro && <p className="text-subtle">{props.intro}</p>}
        </div>
        {props.children}
      </div>
      <Select
        aria-label={t("common.language")}
        value={language}
        className="w-auto"
        onChange={({ target }) => choose(target.value)}
      >
        {LANGUAGES.map((code) => (
          <option key={code} value={code}>
            {nameOf("language", code)}
          </option>
        ))}
      </Select>
    </main>
  );
}

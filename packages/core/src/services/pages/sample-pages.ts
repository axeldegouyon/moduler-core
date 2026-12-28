import { MedusaError } from "@medusajs/framework/utils";
import { editedLocales, PAGE_ROLES, type StoreConfig } from "@moduler/config";
import { languageOf } from "@moduler/languages";
import { type SamplePageName, samplePage } from "@moduler/languages/pages";
import type PagesModuleService from "../../modules/pages/service";
import type { PageDraft, Pages } from "./pages";

/** The pages that the law asks for, apart from those that only help the customers. */
const LEGAL: ReadonlySet<SamplePageName> = new Set(["terms", "privacy", "legal-notice", "cookies"]);

/**
 * Write a draft for each page that the store needs and does not have, for an operator to complete
 * and to publish. A new store also gets one about itself.
 *
 * @param deps The pages, and the languages of the store.
 * @returns The names of the drafts it wrote.
 */
export async function addSamplePages(deps: {
  store: PagesModuleService;
  pages: Pick<Pages, "save">;
  config: Pick<StoreConfig, "locales" | "preparing">;
}): Promise<string[]> {
  const { store, pages, config } = deps;
  const known = await store.listPages({}, { select: ["id", "role"] });
  const names: SamplePageName[] = [
    ...PAGE_ROLES.filter((role) => !known.some((page) => page.role === role)),
    ...(known.length === 0 ? (["about"] as const) : []),
  ];
  const added: string[] = [];
  for (const name of names) {
    const draft = draftOf(name, editedLocales(config));
    if (!draft) continue;
    try {
      await pages.save(draft, "setup");
      added.push(name);
    } catch (error) {
      // Another page has its address: the operator chooses what it is used for.
      if ((error as MedusaError).type !== MedusaError.Types.DUPLICATE_ERROR) throw error;
    }
  }
  return added;
}

/** @param name A sample page. @param locales The languages of the store. @returns It, as a draft. */
function draftOf(name: SamplePageName, locales: readonly string[]): PageDraft | null {
  const texts = Object.fromEntries(
    locales.flatMap((locale) => {
      const language = languageOf(locale);
      const sample = samplePage(name, locale);
      // A country uses the page of its language, so it needs none of its own.
      if (!sample || (language !== locale && locales.includes(language))) return [];
      // Without a path, the address comes from the title, in its language.
      return [[locale, { ...sample, path: "", seo_title: null, seo_description: null }]];
    }),
  );
  if (Object.keys(texts).length === 0) return null;
  return {
    type: LEGAL.has(name) ? "LEGAL" : "PAGE",
    status: "DRAFT",
    role: name === "about" ? null : name,
    tags: [],
    hero_media_id: null,
    texts,
  };
}

import {
  type ModuleDefinition,
  PAGE_ROLES,
  type PageRole,
  type StoreConfig,
  textsFor,
} from "@moduler/contracts";
import { ownLocales } from "../addresses/index.js";
import { type SamplePageName, samplePage } from "../i18n/index.js";
import { StoreError } from "../platform/errors.js";
import type { PageDraft, Pages } from "./pages.js";

/** The pages that the law asks for, apart from those that only help the customers. */
const LEGAL: ReadonlySet<SamplePageName> = new Set(["terms", "privacy", "legal-notice", "cookies"]);

/**
 * Write a draft for each page that the store needs and does not have, for an operator to complete
 * and to publish. A new store also gets one about itself.
 *
 * @param pages The pages.
 * @param config The languages of the store.
 * @param modules The modules that are turned on, which add their part to these pages.
 * @returns The names of the drafts it wrote.
 */
export async function addSamplePages(
  pages: Pick<Pages, "save" | "used">,
  config: Pick<StoreConfig, "locales" | "preparing">,
  modules: readonly Pick<ModuleDefinition, "pages">[],
): Promise<string[]> {
  const { roles, isEmpty } = await pages.used();
  const names: SamplePageName[] = [
    ...PAGE_ROLES.filter((role) => !roles.has(role)),
    ...(isEmpty ? (["about"] as const) : []),
  ];
  const added: string[] = [];
  for (const name of names) {
    const draft = draftOf(name, ownLocales(config), modules);
    if (!draft) continue;
    try {
      await pages.save(draft, "setup");
      added.push(name);
    } catch (error) {
      // Another page has its address: the operator chooses what it is used for.
      if (!(error instanceof StoreError && error.type === "conflict")) throw error;
    }
  }
  return added;
}

/**
 * @param name A sample page.
 * @param locales The languages to write.
 * @param modules What adds its part.
 * @returns The page, as a draft; null when Moduler has none of these languages.
 */
function draftOf(
  name: SamplePageName,
  locales: readonly string[],
  modules: readonly Pick<ModuleDefinition, "pages">[],
): PageDraft | null {
  const texts = Object.fromEntries(
    locales.flatMap((locale) => {
      const sample = samplePage(name, locale);
      if (!sample) return [];
      const parts = name === "about" ? [] : modules.map(({ pages }) => partOf(pages, name, locale));
      const content = [sample.content, ...parts].filter(Boolean).join("\n\n");
      // Without a path, the address comes from the title, in its language.
      return [[locale, { ...sample, content, path: "", seo_title: null, seo_description: null }]];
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

/** @param pages What a module says. @param role A page. @param locale A language. @returns Its part. */
const partOf = (pages: ModuleDefinition["pages"], role: PageRole, locale: string) =>
  pages && textsFor(pages, locale)[role];

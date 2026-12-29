import { PAGE_ROLES, type StoreConfig } from "@moduler/config";
import { type SamplePageName, samplePage } from "@moduler/languages/pages";
import { ownLocales } from "../addresses/index.js";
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
 * @returns The names of the drafts it wrote.
 */
export async function addSamplePages(
  pages: Pick<Pages, "save" | "used">,
  config: Pick<StoreConfig, "locales" | "preparing">,
): Promise<string[]> {
  const { roles, isEmpty } = await pages.used();
  const names: SamplePageName[] = [
    ...PAGE_ROLES.filter((role) => !roles.has(role)),
    ...(isEmpty ? (["about"] as const) : []),
  ];
  const added: string[] = [];
  for (const name of names) {
    const draft = draftOf(name, ownLocales(config));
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

/** @param name A sample page. @param locales The languages to write. @returns It, as a draft. */
function draftOf(name: SamplePageName, locales: readonly string[]): PageDraft | null {
  const texts = Object.fromEntries(
    locales.flatMap((locale) => {
      const sample = samplePage(name, locale);
      // Without a path, the address comes from the title, in its language.
      return sample
        ? [[locale, { ...sample, path: "", seo_title: null, seo_description: null }]]
        : [];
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

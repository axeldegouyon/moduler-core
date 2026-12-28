import type { CatalogText } from "../../modules/catalog-texts/service";

/** What search engines show, when it is not the name and the text of the page. */
export interface Seo {
  title: string | null;
  description: string | null;
}

/**
 * Pick what search engines show of a product or a category.
 *
 * @param texts Its texts by language, if it has any.
 * @returns The titles and the descriptions, by language. One that has neither is not there.
 */
export function seoOf(
  texts: Readonly<Record<string, CatalogText>> | undefined,
): Record<string, Seo> {
  return Object.fromEntries(
    Object.entries(texts ?? {}).flatMap(([locale, { seo_title, seo_description }]) =>
      seo_title || seo_description
        ? [[locale, { title: seo_title, description: seo_description }]]
        : [],
    ),
  );
}

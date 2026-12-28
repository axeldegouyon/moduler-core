/** Everything that comes from the catalog. */
export const CATALOG_TAG = "catalog";
/** The lists that any product may enter or leave: the home page, the categories, the sitemap. */
export const LISTS_TAG = "catalog:lists";
/** The settings that the operators change in the admin. */
export const SETTINGS_TAG = "settings";
/** The pages that the operators write in the admin. */
export const PAGES_TAG = "pages";

/** @param key The id, the handle or a path of a product. @returns The tag of what shows it. */
export const productTag = (key: string): string => `product:${key}`;

/** @param id A category. @returns The tag of the suggestions that come from it. */
export const categoryTag = (id: string): string => `category:${id}`;

/** The last part of an address, now or in the past, with its language. */
export interface LocalPath {
  locale: string;
  path: string;
}

/** What the backend says when only some products changed. */
export interface CatalogChange {
  products: { id: string; handle: string; paths: LocalPath[] }[];
  /** Their categories. */
  categories: { id: string; paths: LocalPath[] }[];
}

/**
 * Read which products changed.
 *
 * @param body What the backend sent.
 * @returns The change, or null when it names nothing: the whole catalog is then out of date.
 */
export function readChange(body: Readonly<Record<string, unknown>>): CatalogChange | null {
  const { products, categories } = body;
  if (!Array.isArray(products) || products.length === 0 || !Array.isArray(categories)) return null;
  const isComplete =
    products.every((product) => isText(product?.handle)) &&
    [...products, ...categories].every((item) => isText(item?.id) && arePaths(item.paths));
  return isComplete ? { products, categories } : null;
}

/** @param change Which products changed. @returns The tags of every answer that shows them. */
export function tagsOf({ products, categories }: CatalogChange): string[] {
  return [
    LISTS_TAG,
    ...new Set(
      products
        .flatMap(({ id, handle, paths }) => [id, handle, ...paths.map(({ path }) => path)])
        .map(productTag),
    ),
    ...categories.map(({ id }) => categoryTag(id)),
  ];
}

/** @param value A value. @returns Whether it is a list of paths. */
function arePaths(value: unknown): value is LocalPath[] {
  return Array.isArray(value) && value.every((one) => isText(one?.locale) && isText(one?.path));
}

/** @param value A value. @returns Whether it is a text that is not empty. */
function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

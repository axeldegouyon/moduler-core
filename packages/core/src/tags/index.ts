import type { Db } from "../platform/database.js";
import { anyOf } from "../platform/database.js";
import { touch } from "../platform/changes.js";

/** What every list of products is about: a changed product may enter or leave any of them. */
export const LISTS = "products";
/** The tree of the categories. */
export const CATEGORIES = "categories";
/** The pages of the store, its texts and its pictures. */
export const PAGES = "pages";

const PRODUCT = "product:";

/** @param id A product. @returns What its page is about. */
export const productTag = (id: string): string => PRODUCT + id;

/** @param tags What changed. @returns The products among it. */
export function productsIn(tags: readonly string[]): string[] {
  return tags.flatMap((tag) => (tag.startsWith(PRODUCT) ? [tag.slice(PRODUCT.length)] : []));
}

/**
 * Say that products change, and with them the bundles that hold them.
 *
 * @param db The transaction.
 * @param productIds The products.
 */
export async function touchProducts(db: Db, productIds: readonly string[]): Promise<void> {
  if (productIds.length === 0) return;
  const bundles = await db
    .selectFrom("variant as part")
    .innerJoin("variant_component as held", "held.component_id", "part.id")
    .innerJoin("variant as bundle", "bundle.id", "held.variant_id")
    .select("bundle.product_id")
    .distinct()
    .where("part.product_id", "=", anyOf(productIds))
    .execute();
  touch(db, LISTS, ...productIds.map(productTag));
  touch(db, ...bundles.map(({ product_id }) => productTag(product_id)));
}

/** @param db The transaction. @param variantIds Variants that change. */
export async function touchVariants(db: Db, variantIds: readonly string[]): Promise<void> {
  if (variantIds.length === 0) return;
  const rows = await db
    .selectFrom("variant")
    .select("product_id")
    .distinct()
    .where("id", "=", anyOf(variantIds))
    .execute();
  await touchProducts(
    db,
    rows.map(({ product_id }) => product_id),
  );
}

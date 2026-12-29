import { sql } from "kysely";
import type { VatClass } from "../platform/money.js";
import { anyOf, type Db } from "../platform/database.js";
import type { LineComponent } from "./parts.js";

/** A variant that is on sale, with everything that a cart shows of it. */
export interface SoldVariant {
  id: string;
  product_id: string;
  sku: string | null;
  title: string;
  translations: Record<string, string>;
  weight_g: number | null;
  vat_class: VatClass;
  /** The words of its product, by language. */
  texts: Record<string, { title: string | null; path: string | null }>;
  image_url: string | null;
  /** What it is made of, when it is a bundle. */
  components: (LineComponent & { weight_g: number | null })[];
  /** Empty when nobody asked for them. */
  categories: string[];
}

/**
 * Read variants, for a cart. In one statement: a cart is read again at each of its changes.
 *
 * @param db The database.
 * @param ids The variants.
 * @param needsCategories Whether a promotion looks at the categories.
 * @returns Those that are on sale.
 */
export async function readSoldVariants(
  db: Db,
  ids: readonly string[],
  needsCategories: boolean,
): Promise<SoldVariant[]> {
  const categories = needsCategories
    ? sql`array(select category_id from product_category where product_id = product.id)`
    : sql`array[]::text[]`;
  const { rows } = await sql<SoldVariant>`
    select variant.id, variant.product_id, variant.sku, variant.title, variant.translations,
      variant.weight_g, product.vat_class, ${categories} as categories,
      (select coalesce(jsonb_object_agg(locale, jsonb_build_object('title', title, 'path', path)), '{}')
        from product_text where product_id = product.id) as texts,
      (select file.url from product_media shown join media_file file on file.id = shown.media_id
        where shown.product_id = product.id order by shown.position limit 1) as image_url,
      (select coalesce(jsonb_agg(jsonb_build_object('variant_id', part.id, 'sku', part.sku,
          'quantity', held.quantity, 'weight_g', part.weight_g) order by part.id), '[]')
        from variant_component held join variant part on part.id = held.component_id
        where held.variant_id = variant.id) as components
    from variant join product on product.id = variant.product_id
    where variant.id = ${anyOf(ids)} and variant.deleted_at is null
      and product.deleted_at is null and product.status = 'PUBLISHED'`.execute(db);
  return rows;
}

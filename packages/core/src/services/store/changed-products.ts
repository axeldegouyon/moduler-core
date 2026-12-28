import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import type { LocalPath } from "../../modules/redirects/service";
import type { Addresses } from "../addresses/addresses";

/** Above this, refreshing the whole catalog costs less than naming what changed. */
const MAX_PRODUCTS = 50;

/** Which records Medusa says it changed. */
export interface CatalogChange {
  productIds?: readonly string[];
  variantIds?: readonly string[];
}

/** What the storefront needs, to refresh the pages of some products only. */
export interface ChangedProducts {
  /** The products, with their addresses, old ones included. */
  products: { id: string; handle: string; paths: LocalPath[] }[];
  /** Their categories. */
  categories: { id: string; paths: LocalPath[] }[];
}

/**
 * Find the products behind a change, deleted ones included, with the bundles that share their
 * stock: the page of a bundle names what it contains.
 *
 * @param container Medusa's container.
 * @param addresses Knows where the products are.
 * @param change The products and the variants that changed.
 * @returns The products, or null when there are too many or one of them is unknown: any page may
 *   then be out of date.
 */
export async function findChangedProducts(
  container: MedusaContainer,
  addresses: Pick<Addresses, "everyPathOf">,
  { productIds = [], variantIds = [] }: CatalogChange,
): Promise<ChangedProducts | null> {
  const catalog = container.resolve(Modules.PRODUCT);
  const all = { withDeleted: true };
  const variants = variantIds.length
    ? await catalog.listProductVariants(
        { id: [...variantIds] },
        { ...all, select: ["id", "product_id"] },
      )
    : [];
  if (variants.length < variantIds.length) return null;
  const changed = new Set([...productIds, ...variants.flatMap((row) => row.product_id ?? [])]);
  if (changed.size === 0 || changed.size > MAX_PRODUCTS) return null;
  const ids = [...new Set([...changed, ...(await sharingStock(container, [...changed]))])];
  const products = await catalog.listProducts(
    { id: ids },
    { ...all, select: ["id", "handle"], relations: ["categories"] },
  );
  if (products.length < ids.length) return null;
  const categories = [
    ...new Map(
      products.flatMap((product) => (product.categories ?? []).map((row) => [row.id, row])),
    ).values(),
  ];
  const [productPaths, categoryPaths] = await Promise.all([
    addresses.everyPathOf("PRODUCT", products),
    addresses.everyPathOf("CATEGORY", categories),
  ]);
  return {
    products: products.map(({ id, handle }) => ({ id, handle, paths: productPaths[id]! })),
    categories: categories.map(({ id }) => ({ id, paths: categoryPaths[id]! })),
  };
}

/** @param container Medusa's container. @param ids Products. @returns Those with the same stock items. */
async function sharingStock(container: MedusaContainer, ids: string[]): Promise<string[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const { data: own } = await query.graph({
    entity: "variant",
    fields: ["inventory_items.inventory_item_id"],
    filters: { product_id: ids },
  });
  const items = (own as unknown as { inventory_items?: { inventory_item_id: string }[] }[]).flatMap(
    (variant) => (variant.inventory_items ?? []).map((item) => item.inventory_item_id),
  );
  if (items.length === 0) return [];
  const { data: links } = await query.graph({
    entity: "product_variant_inventory_item",
    fields: ["variant_id"],
    filters: { inventory_item_id: items },
  });
  const { data: sharing } = await query.graph({
    entity: "variant",
    fields: ["product_id"],
    filters: { id: (links as { variant_id: string }[]).map((link) => link.variant_id) },
  });
  return (sharing as { product_id: string | null }[]).flatMap((row) => row.product_id ?? []);
}

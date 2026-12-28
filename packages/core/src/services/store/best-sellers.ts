import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

const DAYS = 90;
const DAY_MS = 86_400_000;
/** The last orders say enough, and a store with many would be read for too long. */
const MAX_ORDERS = 2_000;
const BATCH = 200;
const MAX_PRODUCTS = 50;

interface SoldOrder {
  items: { product_id: string | null; quantity: unknown }[] | null;
}

/** A product, by the name of its handle. */
export interface BestSeller {
  id: string;
  handle: string;
}

/**
 * List the products that sold the most units lately, then the most recent ones.
 *
 * @param container Medusa's container.
 * @param now The current time.
 * @returns Published products, 50 at most.
 */
export async function listBestSellers(
  container: MedusaContainer,
  now: Date = new Date(),
): Promise<BestSeller[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const units = await countUnits(container, new Date(now.getTime() - DAYS * DAY_MS));
  const ranked = [...units].sort(([, a], [, b]) => b - a).map(([id]) => id);
  const published = async (filters: object) => {
    const { data } = await query.graph({
      entity: "product",
      fields: ["id", "handle"],
      filters: { status: "published", ...filters } as never,
      pagination: { take: MAX_PRODUCTS, order: { created_at: "DESC" } },
    });
    return data as BestSeller[];
  };
  const [sold, recent] = await Promise.all([
    published({ id: ranked.slice(0, MAX_PRODUCTS) }),
    published({}),
  ]);
  sold.sort((a, b) => ranked.indexOf(a.id) - ranked.indexOf(b.id));
  const products = new Map([...sold, ...recent].map((product) => [product.id, product]));
  return [...products.values()].slice(0, MAX_PRODUCTS);
}

/** @param container Medusa's container. @param since The first day. @returns The units sold, by product. */
async function countUnits(container: MedusaContainer, since: Date): Promise<Map<string, number>> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const units = new Map<string, number>();
  for (let skip = 0; skip < MAX_ORDERS; skip += BATCH) {
    const { data } = await query.graph({
      entity: "order",
      fields: ["id", "items.product_id", "items.quantity"],
      filters: { created_at: { $gte: since }, status: { $ne: "canceled" } } as never,
      pagination: { take: BATCH, skip, order: { created_at: "DESC" } },
    });
    for (const item of (data as unknown as SoldOrder[]).flatMap((order) => order.items ?? [])) {
      if (!item.product_id) continue;
      units.set(item.product_id, (units.get(item.product_id) ?? 0) + Number(item.quantity));
    }
    if (data.length < BATCH) break;
  }
  return units;
}

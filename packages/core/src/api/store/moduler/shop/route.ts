import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { localeOf } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";

/** Give the texts and the pictures that the store shows instead of those of its theme. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { shop, config } = await getRuntime(req.scope);
  res.json(await shop.published(localeOf(req) ?? config.defaultLocale));
}

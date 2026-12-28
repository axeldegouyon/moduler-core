import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { getRuntime } from "../../../../../runtime";
import { listBestSellers } from "../../../../../services/store/best-sellers";

/** Name the products whose pages are prepared after a deployment. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { addresses } = await getRuntime(req.scope);
  const products = await listBestSellers(req.scope);
  const paths = await addresses.pathsOf("PRODUCT", products);
  res.json({ products: products.map(({ id }) => ({ id, paths: paths[id] })) });
}

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { listBestSellers } from "../../../../../services/store/best-sellers";

/** Name the products whose pages are prepared after a deployment. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ handles: await listBestSellers(req.scope) });
}

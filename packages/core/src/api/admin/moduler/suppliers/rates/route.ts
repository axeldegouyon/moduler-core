import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { getRuntime } from "../../../../../runtime";

/** Read the shipping prices that the operators write; null when the supplier gives its own. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { supplierDesk, config } = await getRuntime(req.scope);
  res.json({
    rates: await supplierDesk.rates(),
    regions: config.regions.map(({ name, currency, countries }) => ({ name, currency, countries })),
  });
}

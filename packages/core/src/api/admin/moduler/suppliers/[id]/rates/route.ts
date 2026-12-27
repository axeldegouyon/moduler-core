import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { parseInput } from "../../../../../../lib/http";
import { ownRatesSchema } from "../../../../../../modules/supply/domain/own-rates";
import { getRuntime } from "../../../../../../runtime";

/** Change the shipping prices that the operators write. The checkout uses them at once. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const rates = parseInput(ownRatesSchema, req.body);
  await (await getRuntime(req.scope)).supplierDesk.saveRates(req.params.id, rates);
  res.sendStatus(204);
}

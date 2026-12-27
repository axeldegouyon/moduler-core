import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { parseInput } from "../../../../../../../lib/http";
import { getRuntime } from "../../../../../../../runtime";
import { moduleSchema } from "../../../schema";

/** Create what is missing in the service of a module, such as the campaigns. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { family, name } = parseInput(moduleSchema, req.params);
  const { modules } = await getRuntime(req.scope);
  res.json(await modules.prepare(family, name));
}

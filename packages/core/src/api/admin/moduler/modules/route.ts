import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { getRuntime } from "../../../../runtime";

/** List the modules of the store, with their accounts. The keys are never shown. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { modules } = await getRuntime(req.scope);
  res.json({ modules: await modules.list() });
}

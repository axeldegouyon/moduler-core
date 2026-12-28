import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { parseInput } from "../../../../../lib/http";
import { getRuntime } from "../../../../../runtime";

const schema = z.strictObject({ is_external: z.boolean() });

/** Choose who prepares the next orders: an external supplier, or the store itself. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { is_external } = parseInput(schema, req.body);
  await (await getRuntime(req.scope)).supplierDesk.setExternal(is_external);
  res.sendStatus(204);
}

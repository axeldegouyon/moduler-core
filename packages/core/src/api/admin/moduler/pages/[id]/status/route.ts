import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { actorId, idText, parseInput } from "../../../../../../lib/http";
import { getRuntime } from "../../../../../../runtime";

const schema = z.strictObject({ status: z.enum(["DRAFT", "PUBLISHED"]) });

/** Publish a page, or turn it back into a draft. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { status } = parseInput(schema, req.body);
  const { pages } = await getRuntime(req.scope);
  await pages.turn(parseInput(idText, req.params.id), status, actorId(req));
  res.sendStatus(204);
}

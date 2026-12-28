import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { actorId, parseInput } from "../../../../../../lib/http";
import { getRuntime } from "../../../../../../runtime";
import { noteChanges } from "../../../../../admin-guards";
import { moduleSchema } from "../../schema";

/** The module checks the settings and the keys itself, which gives clearer messages. */
const schema = z.strictObject({
  is_active: z.boolean(),
  settings: z.record(z.string().max(64), z.unknown()).default({}),
  secrets: z.record(z.string().max(64), z.string().max(4000)).default({}),
});

/** Turn a module on or off, and change its account. A key that is not sent stays as it is. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { family, name } = parseInput(moduleSchema, req.params);
  const input = parseInput(schema, req.body);
  const { modules } = await getRuntime(req.scope);
  noteChanges(res, await modules.save(family, name, input, actorId(req)));
  res.sendStatus(204);
}

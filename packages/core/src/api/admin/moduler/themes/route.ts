import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { actorId, parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";
import { noteChanges } from "../../../admin-guards";

const schema = z.strictObject({ name: z.string().max(60) });

/** List the themes that the store has, and say which one it shows. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { setup } = await getRuntime(req.scope);
  res.json({ themes: await setup.listThemes() });
}

/** Show the store with another theme. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { name } = parseInput(schema, req.body);
  const { setup } = await getRuntime(req.scope);
  noteChanges(res, await setup.useTheme(name, actorId(req)));
  res.sendStatus(204);
}

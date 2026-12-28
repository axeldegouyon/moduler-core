import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { actorId, idText, parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";

const name = z.string().max(100);
const changesSchema = z.strictObject({
  /** By language, then by name. Null or an empty text gives back the one of the theme. */
  texts: z
    .record(z.string().max(20), z.record(name, z.string().trim().max(2000).nullable()))
    .default({}),
  pictures: z.record(name, idText.nullable()).default({}),
});

/** List the texts and the pictures that the theme asks for, with what the store has. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json({ shop: await (await getRuntime(req.scope)).shop.read() });
}

/** Change texts and pictures of the shop. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const changes = parseInput(changesSchema, req.body);
  const { shop } = await getRuntime(req.scope);
  await shop.save(changes, actorId(req));
  res.json({ shop: await shop.read() });
}

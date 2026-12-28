import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import type { StoreSetup } from "@moduler/config";
import { z } from "@medusajs/framework/zod";
import { actorId, parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";
import { noteChanges } from "../../../admin-guards";

/** `checkSetup` checks each value, which gives clearer messages. */
const schema = z.strictObject({
  theme: z.string().max(60),
  defaultLocale: z.string().max(5),
  locales: z.array(z.string().max(5)).max(100),
  preparing: z.array(z.string().max(5)).max(100),
  defaultRegion: z.string().max(60),
  regions: z.array(z.record(z.string().max(60), z.unknown())).max(50),
});

/** Read the regions, the languages and the design, with what each language still lacks. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  res.json(await (await getRuntime(req.scope)).setup.read());
}

/** Replace the regions, the languages and the design. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const input = parseInput(schema, req.body) as unknown as Omit<StoreSetup, "id">;
  const { setup } = await getRuntime(req.scope);
  noteChanges(res, await setup.save(input, actorId(req)));
  res.sendStatus(204);
}

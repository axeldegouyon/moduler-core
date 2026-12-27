import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { actorId, parseInput } from "../../../../../../lib/http";
import { getRuntime } from "../../../../../../runtime";
import { templateSchema, wordsSchema } from "../../schema";

/** Send an email with samples to the operator who writes it. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const template = parseInput(templateSchema, req.params.template);
  const { locale, ...words } = parseInput(wordsSchema, req.body);
  const { emailDesk } = await getRuntime(req.scope);
  res.json({ to: await emailDesk.sendTest({ template, locale }, words, actorId(req)) });
}

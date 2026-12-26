import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { actorId, parseInput } from "../../../../../lib/http";
import { getRuntime } from "../../../../../runtime";
import { resetSchema, saveSchema, templateSchema } from "../schema";

/** Give an email with everything the editor needs. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const template = parseInput(templateSchema, req.params.template);
  const { emailDesk } = await getRuntime(req.scope);
  res.json({ email: await emailDesk.read(template) });
}

/** Change the words of an email in one language. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const template = parseInput(templateSchema, req.params.template);
  const { locale, updated_at, ...words } = parseInput(saveSchema, req.body);
  const { emailDesk } = await getRuntime(req.scope);
  await emailDesk.save({ template, locale }, words, actorId(req), updated_at);
  res.json({ email: await emailDesk.read(template) });
}

/** Go back to the default words of an email in one language. */
export async function DELETE(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const template = parseInput(templateSchema, req.params.template);
  const { locale, updated_at } = parseInput(resetSchema, req.body);
  const { emailDesk } = await getRuntime(req.scope);
  await emailDesk.reset({ template, locale }, updated_at);
  res.json({ email: await emailDesk.read(template) });
}

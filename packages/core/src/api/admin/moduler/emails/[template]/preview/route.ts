import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { parseInput } from "../../../../../../lib/http";
import { getRuntime } from "../../../../../../runtime";
import { templateSchema, wordsSchema } from "../../schema";

/** Show an email as a customer would receive it, with samples. Nothing is saved. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const template = parseInput(templateSchema, req.params.template);
  const { locale, ...words } = parseInput(wordsSchema, req.body);
  const { emailDesk } = await getRuntime(req.scope);
  const { subject, html } = emailDesk.preview({ template, locale }, words);
  res.json({ subject, html });
}

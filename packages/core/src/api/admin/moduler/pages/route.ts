import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { editedLocales, PAGE_ROLES } from "@moduler/config";
import { z } from "@medusajs/framework/zod";
import { actorId, parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";
import { pageSchema } from "./schema";

const listSchema = z.object({
  text: z.string().trim().max(200).optional(),
  outcome: z.enum(["PAGE", "LEGAL", "ARTICLE"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** List the pages, the last changed first. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { text, outcome, limit, offset } = parseInput(listSchema, req.query);
  const { pageStore, pages: library, config } = await getRuntime(req.scope);
  const [pages, count] = await pageStore.listAndCountPages(
    { ...(outcome && { type: outcome }), ...(text && { q: text }) } as never,
    { relations: ["texts"], order: { updated_at: "DESC" }, take: limit, skip: offset },
  );
  res.json({
    pages: pages.map(({ id, type, status, role, updated_at, texts }) => ({
      id,
      type,
      status,
      role,
      updated_at,
      title: (texts.find(({ locale }) => locale === config.defaultLocale) ?? texts[0])?.title ?? id,
      locales: texts.map(({ locale }) => locale).sort(),
    })),
    count,
    locales: editedLocales(config),
    default_locale: config.defaultLocale,
    roles: PAGE_ROLES,
    missing: await library.missing(),
  });
}

/** Create a page. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const draft = parseInput(pageSchema, req.body);
  const page = await (await getRuntime(req.scope)).pages.save(draft, actorId(req));
  res.status(201).json({ page });
}

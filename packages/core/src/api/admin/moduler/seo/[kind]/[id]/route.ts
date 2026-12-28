import { editedLocales } from "@moduler/config";
import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { z } from "@medusajs/framework/zod";
import { idText, parseInput } from "../../../../../../lib/http";
import type { CatalogKind } from "../../../../../../modules/catalog-texts/service";
import { getRuntime } from "../../../../../../runtime";

const KINDS: Readonly<Record<string, CatalogKind>> = {
  products: "PRODUCT",
  categories: "CATEGORY",
};

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .default("")
    .transform((text) => text || null);

const seoSchema = z.strictObject({
  texts: z.record(
    z.string().max(20),
    z.strictObject({
      path: z.string().trim().max(100).default(""),
      title: optional(120),
      description: optional(320),
    }),
  ),
});

/** @param req A request. @returns What it is about. @throws {MedusaError} If it is unknown. */
function subjectOf(req: MedusaRequest): { kind: CatalogKind; id: string } {
  const kind = KINDS[req.params.kind!];
  if (!kind) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Unknown product or category");
  return { kind, id: parseInput(idText, req.params.id) };
}

/** Give the address of a product or a category, and what search engines show, in each language. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { catalogTexts, config } = await getRuntime(req.scope);
  const { kind, id } = subjectOf(req);
  const texts = (await catalogTexts.read(kind, [id]))[id] ?? {};
  res.json({
    locales: editedLocales(config),
    default_locale: config.defaultLocale,
    texts: Object.fromEntries(
      Object.entries(texts).map(([locale, { path, seo_title, seo_description }]) => [
        locale,
        { path, title: seo_title, description: seo_description },
      ]),
    ),
  });
}

/** Replace them. An empty address is made from the name. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { texts } = parseInput(seoSchema, req.body);
  const { addresses, storefrontCache } = await getRuntime(req.scope);
  const { kind, id } = subjectOf(req);
  await addresses.save(
    kind,
    id,
    Object.fromEntries(
      Object.entries(texts).map(([locale, { path, title, description }]) => [
        locale,
        { path, seo_title: title, seo_description: description },
      ]),
    ),
  );
  await storefrontCache.expireCatalog(kind === "PRODUCT" ? { productIds: [id] } : undefined);
  res.sendStatus(204);
}

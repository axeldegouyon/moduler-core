import { countryCodeSchema, editedLocales, localeSchema } from "@moduler/contracts";
import { z } from "zod";
import {
  type App,
  idOf,
  idText,
  longText,
  pageQuery,
  readBody,
  readQuery,
  shortText,
} from "../http.js";

const HANDLE = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(100);
/** A text that may be left empty: what is empty comes from another language, or from the title. */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((text) => text || null);
const words = z.record(localeSchema, z.string().trim().max(200));
const searchTexts = {
  path: z.string().trim().max(100).optional(),
  seo_title: optional(120).optional(),
  seo_description: optional(320).optional(),
};
const amount = z.number().nonnegative().max(1e9);
/** What the modules keep, by their name. Each one checks its own part. */
const modules = z.record(idText, z.record(idText, z.json())).optional();

const productSchema = z.strictObject({
  handle: HANDLE.optional(),
  kind: idText.optional(),
  status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
  vat_class: z.enum(["NORMAL", "REDUCED", "ZERO"]).optional(),
  texts: z
    .record(
      localeSchema,
      z.strictObject({
        title: optional(200).optional(),
        subtitle: optional(300).optional(),
        description: optional(20_000).optional(),
        attributes: z.record(z.string().max(60), z.unknown()).optional(),
        ...searchTexts,
      }),
    )
    .optional(),
  media_ids: z.array(idText).max(50).optional(),
  category_ids: z.array(idText).max(100).optional(),
  options: z
    .array(
      z.strictObject({
        title: shortText,
        translations: words.optional(),
        values: z
          .array(z.strictObject({ value: shortText, translations: words.optional() }))
          .min(1)
          .max(100),
      }),
    )
    .max(5)
    .optional(),
  variants: z
    .array(
      z.strictObject({
        id: idText.optional(),
        sku: optional(100),
        title: z.string().trim().max(200).optional(),
        translations: words.optional(),
        options: z.record(z.string().max(200), z.string().max(200)).default({}),
        prices: z
          .array(
            z.strictObject({
              currency_code: z.string().regex(/^[a-z]{3}$/),
              min_quantity: z.number().int().min(1).max(100_000).default(1),
              amount,
            }),
          )
          .max(200)
          .optional(),
        components: z
          .array(z.strictObject({ variant_id: idText, quantity: z.number().int().min(1).max(100) }))
          .max(50)
          .optional(),
        modules,
      }),
    )
    .max(500)
    .optional(),
  safety: z
    .strictObject({
      manufacturer_name: shortText,
      manufacturer_address: longText,
      manufacturer_country: countryCodeSchema,
      responsible_person_name: optional(200),
      responsible_person_address: optional(5000),
      identifier: shortText,
      warnings: z.record(localeSchema, longText),
    })
    .optional(),
  modules,
});
const categorySchema = z.strictObject({
  handle: HANDLE.optional(),
  parent_id: idText.nullable().optional(),
  position: z.number().int().min(0).max(100_000).optional(),
  is_published: z.boolean().optional(),
  texts: z
    .record(
      localeSchema,
      z.strictObject({
        name: optional(200).optional(),
        description: optional(20_000).optional(),
        ...searchTexts,
      }),
    )
    .optional(),
});
const claimSchema = z.strictObject({
  locale: localeSchema,
  claim_text: shortText,
  evidence_ref: optional(200),
});

/** @param app Where the operators write the catalog. */
export function catalogAdminRoutes(app: App): void {
  app.get("/products", async (c) => {
    const schema = pageQuery.extend({
      status: z.enum(["DRAFT", "PUBLISHED"]).optional(),
      category_id: idText.optional(),
    });
    return c.json(await c.var.features.products.list(readQuery(c, schema)));
  });
  app.post("/products", async (c) => {
    const { products } = c.var.features;
    const id = await products.save(null, await readBody(c, productSchema), c.var.operator.id);
    return c.json({ id }, 201);
  });
  app.get("/products/:id", async (c) => {
    const { products, config } = c.var.features;
    const product = await products.read(idOf(c));
    return c.json({ product, locales: editedLocales(config) });
  });
  app.post("/products/:id", async (c) => {
    const { products } = c.var.features;
    await products.save(idOf(c), await readBody(c, productSchema), c.var.operator.id);
    return c.body(null, 204);
  });
  app.delete("/products/:id", async (c) => {
    await c.var.features.products.remove(idOf(c));
    return c.body(null, 204);
  });

  app.post("/products/:id/claims", async (c) => {
    const claim = await readBody(c, claimSchema);
    await c.var.features.claims.add([{ ...claim, product_id: idOf(c) }]);
    return c.body(null, 201);
  });
  app.post("/claims/:id", async (c) => {
    const changes = await readBody(c, claimSchema.omit({ locale: true }).partial());
    await c.var.features.claims.edit(idOf(c), changes);
    return c.body(null, 204);
  });
  app.post("/claims/:id/approve", async (c) => {
    await c.var.features.claims.approve(idOf(c), c.var.operator.id);
    return c.body(null, 204);
  });
  app.delete("/claims/:id", async (c) => {
    await c.var.features.claims.remove(idOf(c));
    return c.body(null, 204);
  });

  app.get("/categories", async (c) => {
    const { categories, config } = c.var.features;
    return c.json({ categories: await categories.list(), locales: editedLocales(config) });
  });
  app.post("/categories", async (c) => {
    const id = await c.var.features.categories.save(null, await readBody(c, categorySchema));
    return c.json({ id }, 201);
  });
  app.post("/categories/:id", async (c) => {
    await c.var.features.categories.save(idOf(c), await readBody(c, categorySchema));
    return c.body(null, 204);
  });
  app.delete("/categories/:id", async (c) => {
    await c.var.features.categories.remove(idOf(c));
    return c.body(null, 204);
  });
}

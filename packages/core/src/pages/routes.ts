import { editedLocales, mediaInPage, PAGE_ROLES } from "@moduler/contracts";
import { z } from "zod";
import { type App, idOf, idText, localeOf, pageQuery, readBody, readQuery } from "../http.js";

const TYPES = ["PAGE", "LEGAL", "ARTICLE"] as const;
const STATUSES = ["DRAFT", "PUBLISHED"] as const;

/** @param max The longest text. @returns A text that may be left empty. */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((text) => text || null);
const draftSchema = z.strictObject({
  type: z.enum(TYPES),
  status: z.enum(STATUSES),
  role: z.string().max(40).nullable().default(null),
  tags: z
    .array(z.string().trim().min(1).max(40))
    .max(20)
    .default([])
    .transform((tags) => [...new Set(tags)]),
  hero_media_id: idText.nullable().default(null),
  texts: z.record(
    z.string().max(20),
    z.strictObject({
      path: z.string().trim().max(100).default(""),
      title: z.string().trim().min(1).max(120),
      description: z.string().trim().max(320).default(""),
      content: z.string().max(200_000),
      seo_title: optional(120),
      seo_description: optional(320),
    }),
  ),
});
const changeSchema = draftSchema.extend({
  /** What the editor opened, so that it does not undo what someone else saved meanwhile. */
  updated_at: z.iso.datetime(),
});

/** @param app Where the storefront reads the pages. */
export function pageShopRoutes(app: App): void {
  app.get("/pages", async (c) => c.json({ pages: await c.var.features.pages.published() }));
  app.get("/pages/:id/content", async (c) =>
    c.json(await c.var.features.pages.content(idOf(c), localeOf(c))),
  );
}

/** @param app Where the operators write the pages. */
export function pageAdminRoutes(app: App): void {
  app.get("/pages", async (c) => {
    const { pages, config } = c.var.features;
    const search = readQuery(c, pageQuery.extend({ type: z.enum(TYPES).optional() }));
    const [found, missing] = await Promise.all([pages.list(search), pages.missing()]);
    return c.json({
      ...{ ...found, missing, roles: PAGE_ROLES },
      ...{ locales: editedLocales(config), default_locale: config.defaultLocale },
    });
  });
  app.post("/pages", async (c) => {
    const draft = await readBody(c, draftSchema);
    const page = await c.var.features.pages.save(draft, c.var.operator.id);
    return c.json({ page }, 201);
  });
  app.get("/pages/:id", async (c) => {
    const { pages, media, links, config } = c.var.features;
    const page = await pages.read(idOf(c));
    const shown = page.texts.flatMap(({ content }) => mediaInPage(content));
    return c.json({
      page,
      media: await media.pictures([...shown, ...(page.hero_media_id ? [page.hero_media_id] : [])]),
      ...{ locales: editedLocales(config), default_locale: config.defaultLocale },
      ...{ roles: PAGE_ROLES, store_url: links.storeUrl },
    });
  });
  app.post("/pages/:id", async (c) => {
    const { updated_at: updatedAt, ...draft } = await readBody(c, changeSchema);
    const known = { id: idOf(c), updatedAt };
    return c.json({ page: await c.var.features.pages.save(draft, c.var.operator.id, known) });
  });
  app.post("/pages/:id/status", async (c) => {
    const { status } = await readBody(c, z.strictObject({ status: z.enum(STATUSES) }));
    await c.var.features.pages.turn(idOf(c), status, c.var.operator.id);
    return c.body(null, 204);
  });
  app.delete("/pages/:id", async (c) => {
    await c.var.features.pages.remove(idOf(c));
    return c.body(null, 204);
  });
}

import { EMAIL_TEMPLATES } from "@moduler/config";
import { z } from "zod";
import { type App, parseInput, readBody, type Request } from "../http.js";

/** When the words that the operator opened were saved; null for those of the store. */
const openedAt = z.iso.datetime().nullable();
const locale = z.string().max(20);
const wordsSchema = z.strictObject({
  locale,
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(10_000),
  action: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .transform((label) => label || null),
});

/** @param c A request. @returns The email that its address names. */
const templateOf = (c: Request) => parseInput(z.enum(EMAIL_TEMPLATES), c.req.param("template"));

/** @param app Where the operators write the emails of the store. */
export function emailAdminRoutes(app: App): void {
  app.get("/emails", async (c) => c.json({ emails: await c.var.features.emailDesk.list() }));
  app.get("/emails/:template", async (c) =>
    c.json({ email: await c.var.features.emailDesk.read(templateOf(c)) }),
  );
  app.post("/emails/:template", async (c) => {
    const { emailDesk } = c.var.features;
    const template = templateOf(c);
    const body = await readBody(c, wordsSchema.extend({ updated_at: openedAt }));
    const { locale, updated_at, ...words } = body;
    await emailDesk.save({ template, locale }, words, c.var.operator.id, updated_at);
    return c.json({ email: await emailDesk.read(template) });
  });
  app.delete("/emails/:template", async (c) => {
    const { emailDesk } = c.var.features;
    const template = templateOf(c);
    const body = await readBody(c, z.strictObject({ locale, updated_at: openedAt }));
    await emailDesk.reset({ template, locale: body.locale }, body.updated_at);
    return c.json({ email: await emailDesk.read(template) });
  });
  app.post("/emails/:template/preview", async (c) => {
    const { locale, ...words } = await readBody(c, wordsSchema);
    const key = { template: templateOf(c), locale };
    const { subject, html } = c.var.features.emailDesk.preview(key, words);
    return c.json({ subject, html });
  });
  app.post("/emails/:template/try", async (c) => {
    const { locale, ...words } = await readBody(c, wordsSchema);
    const key = { template: templateOf(c), locale };
    return c.json({ to: await c.var.features.emailDesk.sendTest(key, words, c.var.operator.id) });
  });
}

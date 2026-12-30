import { editedLocales, localeSchema } from "@moduler/contracts";
import { z } from "zod";
import { type App, idOf, pageQuery, readBody, readQuery, shortText } from "../http.js";
import { invalid } from "../platform/errors.js";

/** What a request with a picture may weigh, in megabytes: 20, written as text. */
export const MEDIA_BODY = 28;

const uploadSchema = z.strictObject({ name: shortText, content: z.base64() });
const changeSchema = z.strictObject({
  name: shortText.optional(),
  /** By language; an empty one deletes it. */
  alt: z.record(localeSchema, z.string().trim().max(300)).optional(),
});

/** @param app Where the operators keep the pictures. */
export function mediaAdminRoutes(app: App): void {
  app.get("/media", async (c) => {
    const { media, config } = c.var.features;
    const found = await media.list(readQuery(c, pageQuery));
    return c.json({ ...found, locales: editedLocales(config) });
  });
  app.post("/media", async (c) => {
    const { name, content } = await readBody(c, uploadSchema);
    c.set("changes", ["name", "content"]);
    const media = await c.var.features.media.add({
      ...{ name, content: Buffer.from(content, "base64"), operatorId: c.var.operator.id },
    });
    return c.json({ media }, 201);
  });
  app.post("/media/:id", async (c) => {
    const changes = await readBody(c, changeSchema);
    const { media, config } = c.var.features;
    const known = editedLocales(config);
    if (Object.keys(changes.alt ?? {}).some((locale) => !known.includes(locale))) {
      throw invalid("The store does not have this language");
    }
    return c.json({ media: await media.change(idOf(c), changes) });
  });
  app.delete("/media/:id", async (c) => {
    await c.var.features.media.remove(idOf(c));
    return c.body(null, 204);
  });
}

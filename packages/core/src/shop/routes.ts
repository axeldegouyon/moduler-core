import { publicSettings, withSettings } from "@moduler/contracts";
import { z } from "zod";
import { type App, idText, localeOf, readBody } from "../http.js";

const nameText = z.string().max(100);
const changesSchema = z.strictObject({
  /** By language, then by name. Null or an empty text gives back the one of the theme. */
  texts: z
    .record(z.string().max(20), z.record(nameText, z.string().trim().max(2000).nullable()))
    .default({}),
  pictures: z.record(nameText, idText.nullable()).default({}),
});

/** @param app Where the storefront reads the settings, the texts and the pictures of the shop. */
export function shopRoutes(app: App): void {
  app.get("/config", async (c) => {
    const { base, config } = await c.var.latest();
    return c.json(withSettings(base, publicSettings(config)));
  });
  app.get("/shop", async (c) => c.json(await c.var.features.shopTexts.published(localeOf(c))));
}

/** @param app Where the operators change the texts and the pictures of the shop. */
export function shopAdminRoutes(app: App): void {
  app.get("/shop", async (c) => c.json({ shop: await c.var.features.shopTexts.read() }));
  app.post("/shop", async (c) => {
    const changes = await readBody(c, changesSchema);
    const { shopTexts } = c.var.features;
    await shopTexts.save(changes, c.var.operator.id);
    return c.json({ shop: await shopTexts.read() });
  });
}

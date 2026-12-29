import { z } from "zod";
import { type App, idText, pageQuery, readBody, readQuery } from "../http.js";

const stockSchema = z.strictObject({
  levels: z
    .array(
      z.strictObject({
        variant_id: idText,
        /** Null when it is never out of stock. */
        on_hand: z.number().int().min(0).max(100_000_000).nullable(),
      }),
    )
    .min(1)
    .max(1000),
});

/** @param app Where the operators count what they have. */
export function stockAdminRoutes(app: App): void {
  app.get("/stock", async (c) => {
    const { stock, products } = c.var.features;
    const { levels, count } = await stock.list(readQuery(c, pageQuery));
    return c.json({ levels: await products.titled(levels), count });
  });
  app.post("/stock", async (c) => {
    const { levels } = await readBody(c, stockSchema);
    const { stock } = c.var.features;
    const location_id = await stock.mainPlace();
    await stock.set(levels.map((level) => ({ ...level, location_id })));
    return c.body(null, 204);
  });
}

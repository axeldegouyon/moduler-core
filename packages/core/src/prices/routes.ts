import { z } from "zod";
import { type App, idOf, idText, pageQuery, readBody, readQuery, shortText } from "../http.js";

const moment = z.iso
  .datetime({ offset: true })
  .nullable()
  .transform((text) => (text ? new Date(text) : null));
const saleSchema = z.strictObject({
  name: shortText,
  is_active: z.boolean(),
  starts_at: moment,
  ends_at: moment,
  prices: z
    .array(
      z.strictObject({
        variant_id: idText,
        currency_code: z.string().regex(/^[a-z]{3}$/),
        amount: z.number().nonnegative().max(1e9),
      }),
    )
    .max(10_000),
});

/** @param app Where the operators prepare the sales. */
export function priceAdminRoutes(app: App): void {
  app.get("/sales", async (c) =>
    c.json(await c.var.features.prices.sales(readQuery(c, pageQuery))),
  );
  app.post("/sales", async (c) =>
    c.json({ id: await c.var.features.prices.saveSale(null, await readBody(c, saleSchema)) }, 201),
  );
  app.get("/sales/:id", async (c) => {
    const { prices, products } = c.var.features;
    const sale = await prices.sale(idOf(c));
    return c.json({ sale: { ...sale, prices: await products.titled(sale.prices) } });
  });
  app.post("/sales/:id", async (c) => {
    await c.var.features.prices.saveSale(idOf(c), await readBody(c, saleSchema));
    return c.body(null, 204);
  });
  app.delete("/sales/:id", async (c) => {
    await c.var.features.prices.deleteSale(idOf(c));
    return c.body(null, 204);
  });
}

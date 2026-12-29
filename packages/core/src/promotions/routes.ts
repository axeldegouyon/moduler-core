import { z } from "zod";
import {
  type App,
  emailText,
  idOf,
  idText,
  pageQuery,
  readBody,
  readQuery,
  shortText,
} from "../http.js";

const moment = z.iso
  .datetime({ offset: true })
  .nullish()
  .transform((text) => (text ? new Date(text) : null));
const currency = z
  .string()
  .regex(/^[a-z]{3}$/)
  .nullish()
  .transform((code) => code ?? null);
const usageLimit = z
  .number()
  .int()
  .min(1)
  .max(1e9)
  .nullish()
  .transform((count) => count ?? null);
const promotionSchema = z.strictObject({
  name: shortText,
  status: z.enum(["DRAFT", "ACTIVE"]),
  kind: z.enum(["PERCENT", "FIXED"]),
  value: z.number().positive().max(1e9),
  currency_code: currency,
  applies_to: z.enum(["ITEMS", "SHIPPING"]),
  is_automatic: z.boolean(),
  minimum_amount: z
    .number()
    .positive()
    .max(1e9)
    .nullish()
    .transform((amount) => amount ?? null),
  minimum_currency: currency,
  starts_at: moment,
  ends_at: moment,
  usage_limit: usageLimit,
  product_ids: z.array(idText).max(1000).default([]),
  category_ids: z.array(idText).max(1000).default([]),
});
const codeSchema = z.strictObject({
  code: z.string().trim().min(1).max(63),
  usage_limit: usageLimit,
  expires_at: moment,
  affiliate_id: idText.nullish(),
  recipient_email: emailText.nullish(),
  reason: shortText.nullish(),
});
const couponSchema = z.strictObject({
  email: emailText,
  reason: shortText,
  days: z.number().int().min(1).max(365),
});

/** @param app Where the operators lower the prices. */
export function promotionAdminRoutes(app: App): void {
  app.get("/promotions", async (c) =>
    c.json(await c.var.features.promotions.list(readQuery(c, pageQuery))),
  );
  app.post("/promotions", async (c) => {
    const { promotions } = c.var.features;
    return c.json({ id: await promotions.save(null, await readBody(c, promotionSchema)) }, 201);
  });
  app.get("/promotions/:id", async (c) => {
    const { promotions, products } = c.var.features;
    const promotion = await promotions.read(idOf(c));
    return c.json({
      promotion: { ...promotion, products: await products.titled(promotion.products) },
    });
  });
  app.post("/promotions/:id", async (c) => {
    await c.var.features.promotions.save(idOf(c), await readBody(c, promotionSchema));
    return c.body(null, 204);
  });
  app.delete("/promotions/:id", async (c) => {
    await c.var.features.promotions.remove(idOf(c));
    return c.body(null, 204);
  });
  app.get("/promotions/:id/codes", async (c) =>
    c.json(await c.var.features.promotions.codes(idOf(c), readQuery(c, pageQuery))),
  );
  app.post("/promotions/:id/codes", async (c) => {
    const code = await readBody(c, codeSchema);
    return c.json({ code: await c.var.features.promotions.addCode(idOf(c), code) }, 201);
  });
  // A code for one person, that works once: to make up for a problem.
  app.post("/promotions/:id/coupons", async (c) => {
    const { days, ...recipient } = await readBody(c, couponSchema);
    const { promotions } = c.var.features;
    const { name } = await promotions.read(idOf(c));
    return c.json({ code: await promotions.issue(name, recipient, days) }, 201);
  });
  app.delete("/promotions/:id/codes/:code_id", async (c) => {
    await c.var.features.promotions.removeCode(idOf(c, "code_id"));
    return c.body(null, 204);
  });
}

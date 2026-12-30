import {
  type CoreServices,
  emailText,
  type FeatureRoutes,
  idOf,
  idText,
  pageQuery,
  readBody,
  readQuery,
  shortText,
} from "@moduler/sdk/feature";
import { z } from "@moduler/sdk";
import type { Promotions } from "./promotions.ts";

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
  recipient_email: emailText.nullish(),
  reason: shortText.nullish(),
});
const couponSchema = z.strictObject({
  email: emailText,
  reason: shortText,
  days: z.number().int().min(1).max(365),
});

/** Where the operators lower the prices. */
export const routes: FeatureRoutes<{
  promotions: Promotions;
  products: CoreServices["products"];
}> = {
  admin(app, own) {
    app.get("/", async (c) => c.json(await own(c).promotions.list(readQuery(c, pageQuery))));
    app.post("/", async (c) => {
      const promotion = await readBody(c, promotionSchema);
      return c.json({ id: await own(c).promotions.save(null, promotion) }, 201);
    });
    app.get("/:id", async (c) => {
      const { promotions, products } = own(c);
      const promotion = await promotions.read(idOf(c));
      return c.json({
        promotion: { ...promotion, products: await products.titled(promotion.products) },
      });
    });
    app.post("/:id", async (c) => {
      await own(c).promotions.save(idOf(c), await readBody(c, promotionSchema));
      return c.body(null, 204);
    });
    app.delete("/:id", async (c) => {
      await own(c).promotions.remove(idOf(c));
      return c.body(null, 204);
    });
    app.get("/:id/codes", async (c) =>
      c.json(await own(c).promotions.codes(idOf(c), readQuery(c, pageQuery))),
    );
    app.post("/:id/codes", async (c) => {
      const code = await readBody(c, codeSchema);
      return c.json({ code: await own(c).promotions.addCode(idOf(c), code) }, 201);
    });
    // A code for one person, that works once: to make up for a problem.
    app.post("/:id/coupons", async (c) => {
      const { days, ...recipient } = await readBody(c, couponSchema);
      const { promotions } = own(c);
      const { name } = await promotions.read(idOf(c));
      return c.json({ code: await promotions.issue(name, recipient, days) }, 201);
    });
    app.delete("/:id/codes/:code_id", async (c) => {
      await own(c).promotions.removeCode(idOf(c, "code_id"));
      return c.body(null, 204);
    });
  },
};

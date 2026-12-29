import { subjectIdSchema } from "@moduler/config";
import { z } from "zod";
import {
  addressSchema,
  type App,
  emailText,
  idOf,
  idText,
  localeOf,
  readBody,
  readQuery,
} from "../http.js";
import { limit } from "../limits.js";
import { notFound, unauthorized } from "../platform/errors.js";
import { methodOf } from "./carts.js";

const itemSchema = z.object({
  variant_id: idText,
  quantity: z.number().int().min(1).max(10_000).default(1),
  interval_days: z.number().int().positive().max(3650).nullish(),
});
const quantitySchema = z.object({ quantity: z.number().int().min(0).max(10_000) });
const codeSchema = z.object({ code: z.string().max(64) });
/** Who browses, once they agreed to be followed. */
const visitorSchema = z.object({
  subject_id: subjectIdSchema.optional(),
  /** Their browser, for the advertising that they accept; null when they refuse it. */
  user_agent: z.string().max(512).nullish(),
});
const detailsSchema = visitorSchema.extend({
  email: emailText.optional(),
  shipping_address: addressSchema.optional(),
  billing_address: addressSchema.nullish(),
});
const estimateSchema = z.object({
  country: z
    .string()
    .regex(/^[A-Za-z]{2}$/)
    .transform((code) => code.toLowerCase()),
  variant_id: idText,
  quantity: z.coerce.number().int().min(1).max(10_000).default(1),
  interval_days: z.coerce.number().int().positive().max(3650).optional(),
});

/** @param app Where the storefront changes the carts. Whoever knows the id of one may read it. */
export function cartShopRoutes(app: App): void {
  app.use("/carts", limit("carts", 10));
  app.use("/carts/*", limit("carts", 10));
  app.post("/carts", async (c) => {
    const visitor = await readBody(c, visitorSchema);
    const { carts, customers } = c.var.features;
    const owner = { ...(await customers.ownerOf(c.req.raw)), ...visitor };
    const id = await carts.create(localeOf(c), owner);
    return c.json({ cart: await carts.view(id) });
  });
  app.get("/carts/:id", async (c) => c.json({ cart: await c.var.features.carts.view(idOf(c)) }));
  app.post("/carts/:id/items", async (c) => {
    const item = await readBody(c, itemSchema);
    const { carts, customers } = c.var.features;
    // Only a customer has an account where the subscription can be stopped.
    if (item.interval_days && !(await customers.signedIn(c.req.raw))) {
      throw unauthorized("Sign in first");
    }
    return c.json({ cart: await carts.add(idOf(c), item) });
  });
  app.post("/carts/:id/items/:line", async (c) => {
    const { quantity } = await readBody(c, quantitySchema);
    const { carts } = c.var.features;
    return c.json({ cart: await carts.setQuantity(idOf(c), idOf(c, "line"), quantity) });
  });
  // Slower: a robot would try codes until one works.
  app.post("/carts/:id/code", limit("coupon"), async (c) => {
    const { code } = await readBody(c, codeSchema);
    return c.json(await c.var.features.carts.applyCode(idOf(c), code));
  });
  app.post("/carts/:id/details", async (c) => {
    const { subject_id, user_agent, ...details } = await readBody(c, detailsSchema);
    const { carts, customers } = c.var.features;
    const owner = {
      ...(await customers.ownerOf(c.req.raw)),
      ...(subject_id && { subject_id }),
      ...(user_agent !== undefined && { user_agent }),
    };
    return c.json({ cart: await carts.setDetails(idOf(c), details, owner) });
  });
  app.post("/carts/:id/locale", async (c) =>
    c.json({ cart: await c.var.features.carts.move(idOf(c), localeOf(c)) }),
  );
  app.get("/carts/:id/shipping", async (c) =>
    c.json({ options: await c.var.features.carts.shippingOptions(idOf(c)) }),
  );
  app.post("/carts/:id/shipping", async (c) => {
    const { option_id } = await readBody(c, z.object({ option_id: idText }));
    return c.json({ cart: await c.var.features.carts.chooseShipping(idOf(c), option_id) });
  });
  app.get("/delivery-estimate", limit("read", 20), async (c) => {
    const { country, variant_id, quantity, interval_days = null } = readQuery(c, estimateSchema);
    const { pricing, config } = c.var.features;
    const region = config.regions.find(({ countries }) => countries.includes(country));
    if (!region) throw notFound("The store does not sell there");
    const { quotes } = await pricing.price({
      region_id: region.id,
      locale: localeOf(c),
      email: null,
      country_code: country,
      lines: [{ id: variant_id, variant_id, quantity, unit_price: null, interval_days }],
      promotion_code_id: null,
    });
    return c.json({ methods: quotes.map(methodOf) });
  });
}

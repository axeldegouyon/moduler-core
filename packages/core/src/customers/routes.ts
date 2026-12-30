import { z } from "zod";
import { signInRoutes } from "../accounts/index.js";
import {
  type App,
  addressSchema,
  emailText,
  idOf,
  pageQuery,
  readBody,
  readQuery,
} from "../http.js";
import { describeCard } from "../payments/index.js";
import { customersOnly } from "./guards.js";

const savedAddressSchema = addressSchema.extend({
  is_default_shipping: z.boolean().default(false),
});

/** @param app Where the customers sign in and read their account. */
export function customerShopRoutes(app: App): void {
  signInRoutes(app, (c) => c.var.features.customers.audience);
  app.use("/account", customersOnly);
  app.use("/account/*", customersOnly);
  app.get("/account", async (c) => {
    const { customer, features } = c.var;
    const [profile, cards] = await Promise.all([
      features.customers.profile(customer),
      features.cards.usable(customer.id),
    ]);
    return c.json({ account: { ...profile, cards: cards.map(describeCard) } });
  });
  app.post("/account/addresses", async (c) => {
    const { is_default_shipping, ...address } = await readBody(c, savedAddressSchema);
    const { customers } = c.var.features;
    const saved = await customers.saveAddress(
      c.var.customer.id,
      null,
      address,
      is_default_shipping,
    );
    return c.json({ address: saved });
  });
  app.post("/account/addresses/:id", async (c) => {
    const { is_default_shipping, ...address } = await readBody(c, savedAddressSchema);
    const { customers } = c.var.features;
    const saved = await customers.saveAddress(
      c.var.customer.id,
      idOf(c),
      address,
      is_default_shipping,
    );
    return c.json({ address: saved });
  });
  app.delete("/account/addresses/:id", async (c) => {
    await c.var.features.customers.removeAddress(c.var.customer.id, idOf(c));
    return c.body(null, 204);
  });
}

const nameText = z
  .string()
  .trim()
  .max(200)
  .nullable()
  .transform((text) => text || null)
  .optional();
const changeSchema = z.strictObject({
  email: emailText.optional(),
  first_name: nameText,
  last_name: nameText,
  phone: nameText,
});

/** @param app Where the operators read and correct the customers. */
export function customerAdminRoutes(app: App): void {
  app.get("/customers", async (c) =>
    c.json(await c.var.features.customers.list(readQuery(c, pageQuery))),
  );
  app.get("/customers/:id", async (c) => {
    const { customers, cards } = c.var.features;
    const found = await customers.read(idOf(c));
    // A provider that does not answer must not hide the customer.
    const kept = await cards.list(found.customer.id).catch(() => null);
    return c.json({ ...found, cards: kept && kept.map(describeCard) });
  });
  app.post("/customers/:id", async (c) => {
    await c.var.features.customers.change(idOf(c), await readBody(c, changeSchema));
    return c.body(null, 204);
  });
  app.delete("/customers/:id", async (c) => {
    await c.var.features.customerRemoval.remove(idOf(c));
    return c.body(null, 204);
  });
  /** Deletes also everything that names them, except what the law asks to keep. */
  app.post("/customers/:id/erase", async (c) => {
    const { customers, privacy } = c.var.features;
    const { customer } = await customers.read(idOf(c));
    await privacy.eraseNow(customer.email);
    return c.body(null, 204);
  });
}

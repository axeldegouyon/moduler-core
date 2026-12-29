import { z } from "zod";
import {
  type App,
  addressSchema,
  emailText,
  idOf,
  localeOf,
  originOf,
  pageQuery,
  readBody,
  readQuery,
  tokenText,
} from "../http.js";
import { limit } from "../limits.js";
import { describeCard } from "../payments/index.js";
import type { SessionActor } from "../platform/sessions.js";
import { customersOnly } from "./guards.js";

const savedAddressSchema = addressSchema.extend({
  is_default_shipping: z.boolean().default(false),
});

/** @param app Where the customers and the affiliates sign in, and where the customers read their account. */
export function customerShopRoutes(app: App): void {
  const signIns: Record<string, SessionActor> = {
    "/sign-in": "customer",
    "/affiliate-portal/sign-in": "affiliate",
  };
  for (const [path, actor] of Object.entries(signIns)) {
    app.post(path, limit("sign-in"), async (c) => {
      const { email } = await readBody(c, z.object({ email: emailText }));
      await c.var.features.signIn.request(actor, email, localeOf(c));
      return c.body(null, 202);
    });
    app.post(`${path}/confirm`, limit("sign-in"), async (c) => {
      const { token } = await readBody(c, z.object({ token: tokenText }));
      return c.json({ token: await c.var.features.signIn.confirm(actor, token, originOf(c)) });
    });
  }
  app.use("/account", customersOnly);
  app.use("/account/*", customersOnly);
  app.get("/account", async (c) => {
    const { customer, features } = c.var;
    const [profile, cards, subscriptions] = await Promise.all([
      features.customers.profile(customer),
      features.cards.usable(customer.id),
      features.config.flags.subscriptions
        ? features.subscriptions.list(customer.id, localeOf(c))
        : [],
    ]);
    return c.json({ account: { ...profile, cards: cards.map(describeCard), subscriptions } });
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
    const { customers, cards, subscriptions } = c.var.features;
    const found = await customers.read(idOf(c));
    const { id } = found.customer;
    const [kept, subscribed] = await Promise.all([
      // A provider that does not answer must not hide the customer.
      cards.list(id).catch(() => null),
      subscriptions.search({ customerId: id, limit: 100, offset: 0 }),
    ]);
    return c.json({
      ...{ ...found, cards: kept && kept.map(describeCard) },
      subscriptions: subscribed.subscriptions,
    });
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

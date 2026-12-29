import { z } from "zod";
import { customersOnly } from "../customers/guards.js";
import { type App, idOf, idText, longText, readBody } from "../http.js";
import { limit } from "../limits.js";
import { notFound } from "../platform/errors.js";
import { describeCard } from "../payments/index.js";

const paymentSchema = z.object({
  provider: idText,
  saves_card: z.boolean().default(false),
  total: z.number().nonnegative().optional(),
});
const buySchema = z.object({
  items: z
    .array(z.object({ variant_id: idText, quantity: z.number().int().min(1).max(100) }))
    .min(1)
    .max(50),
});

/** @param app Where the customers pay. */
export function checkoutShopRoutes(app: App): void {
  app.post("/carts/:id/payment", limit("checkout", 2), async (c) => {
    const { provider, saves_card, total } = await readBody(c, paymentSchema);
    const choice = { provider, savesCard: saves_card, ...(total !== undefined && { total }) };
    return c.json(await c.var.features.checkout.pay(idOf(c), choice));
  });
  app.post("/carts/:id/complete", limit("checkout"), async (c) =>
    c.json(await c.var.features.checkout.complete(idOf(c))),
  );
  app.get("/carts/:id/order", limit("checkout", 4), async (c) =>
    c.json({ order: await c.var.features.checkout.order(idOf(c)) }),
  );
  // Whoever subscribes is signed in: the cart is theirs from now on.
  app.post("/carts/:id/agreement", customersOnly, async (c) => {
    const { mandate_text } = await readBody(c, z.object({ mandate_text: longText }));
    const { carts, config, customers } = c.var.features;
    await carts.setDetails(idOf(c), {}, await customers.ownerOf(c.req.raw));
    const { mandateVersion } = config.subscriptions;
    await carts.agree(idOf(c), { text: mandate_text, version: mandateVersion });
    return c.body(null, 204);
  });

  app.use("/one-click", customersOnly);
  app.use("/one-click/*", customersOnly);
  app.post("/one-click", async (c) => {
    const { items } = await readBody(c, buySchema);
    return c.json(await c.var.features.oneClick.prepare(c.var.customer, items));
  });
  app.post("/one-click/:id/pay", limit("checkout"), async (c) => {
    const { card_id } = await readBody(c, z.object({ card_id: idText }));
    return c.json(await c.var.features.oneClick.pay(c.var.customer, idOf(c), card_id));
  });

  app.use("/cards", customersOnly);
  app.use("/cards/*", customersOnly);
  app.get("/cards", async (c) => {
    const cards = await c.var.features.cards.usable(c.var.customer.id);
    return c.json({ cards: cards.map(describeCard) });
  });
  app.delete("/cards/:id", async (c) => {
    await c.var.features.cards.remove(c.var.customer.id, idOf(c));
    return c.body(null, 204);
  });
}

/** @param app What the payment providers call. Their signature is checked on the exact body. */
export function paymentHooks(app: App): void {
  app.post("/payment/:name", async (c) => {
    const { paymentMessages } = c.var.features;
    const body = await c.req.text();
    if (await paymentMessages.receive(idOf(c, "name"), body, c.req.header()))
      return c.body(null, 200);
    throw notFound("Unknown message");
  });
  app.post("/payouts/:name", async (c) => {
    const { payouts } = c.var.features;
    const body = await c.req.text();
    if (await payouts.receive(idOf(c, "name"), body, c.req.header())) return c.body(null, 200);
    throw notFound("Unknown message");
  });
}

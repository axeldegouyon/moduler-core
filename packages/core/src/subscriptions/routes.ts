import { z } from "zod";
import { customersOnly } from "../customers/guards.js";
import {
  type App,
  idOf,
  idText,
  localeOf,
  readBody,
  readQuery,
  type Request,
  tokenText,
} from "../http.js";
import { notFound } from "../platform/errors.js";
import type { SubscriptionChanges } from "./subscriptions.js";

const ACTIONS = ["skip", "pause", "resume", "cancel"] as const;
const changeSchema = z.object({
  interval_days: z.number().int().positive().optional(),
  quantity: z.number().int().min(1).max(100).optional(),
  address_id: idText.optional(),
  card_id: idText.optional(),
});
const linkSchema = z.object({
  token: tokenText,
  action: z.enum(["view", "skip", "cancel", "pay"]),
});

/** @param c A request. @param id A subscription. @returns The answer that shows it, once it has changed. */
async function show(c: Request, id: string): Promise<Response> {
  const { subscriptions } = c.var.features;
  const [subscription] = await subscriptions.describe([await subscriptions.get(id)], localeOf(c));
  return c.json({ subscription });
}

/** @param app Where the customers manage their subscriptions. */
export function subscriptionShopRoutes(app: App): void {
  // With the link of an email: whoever has it may skip, cancel or pay, but reads no address.
  app.post("/subscriptions/link", async (c) => {
    const { token, action } = await readBody(c, linkSchema);
    const { subscriptions, renewals, links } = c.var.features;
    const id = links.verify("subscription", token);
    if (!id) throw notFound("This link is not valid any more");
    const subscription = await subscriptions.get(id);
    if (action === "pay") return c.json(await renewals.payNow(subscription));
    if (action !== "view") await subscriptions[action](subscription);
    return show(c, id);
  });
  app.use("/subscriptions", customersOnly);
  app.use("/subscriptions/*", customersOnly);
  app.get("/subscriptions", async (c) => {
    const { subscriptions } = c.var.features;
    return c.json({ subscriptions: await subscriptions.list(c.var.customer.id, localeOf(c)) });
  });
  app.post("/subscriptions/:id", async (c) => {
    const body = await readBody(c, changeSchema);
    const { subscriptions } = c.var.features;
    const changes: SubscriptionChanges = {
      ...(body.interval_days && { intervalDays: body.interval_days }),
      ...(body.quantity && { quantity: body.quantity }),
      ...(body.address_id && { addressId: body.address_id }),
      ...(body.card_id && { cardId: body.card_id }),
    };
    await subscriptions.change(await subscriptions.get(idOf(c), c.var.customer.id), changes);
    return show(c, idOf(c));
  });
  app.post("/subscriptions/:id/:action", async (c) => {
    const action = ACTIONS.find((name) => name === c.req.param("action"));
    if (!action) throw notFound("Unknown action");
    const { subscriptions } = c.var.features;
    await subscriptions[action](await subscriptions.get(idOf(c), c.var.customer.id));
    return show(c, idOf(c));
  });
}

/** @param app Where the operators see the subscriptions. */
export function subscriptionAdminRoutes(app: App): void {
  app.get("/subscriptions", async (c) => {
    const schema = z.object({
      status: z.enum(["ACTIVE", "PAUSED", "CANCELLED"]).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    });
    return c.json(await c.var.features.subscriptions.search(readQuery(c, schema)));
  });
  app.post("/subscriptions/:id/cancel", async (c) => {
    const { subscriptions } = c.var.features;
    await subscriptions.cancel(await subscriptions.get(idOf(c)));
    return c.body(null, 204);
  });
}

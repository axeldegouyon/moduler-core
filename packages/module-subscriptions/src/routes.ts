import {
  type CoreServices,
  customersOnly,
  type FeatureRoutes,
  idOf,
  idText,
  localeOf,
  longText,
  notFound,
  readBody,
  readQuery,
  type Request,
  tokenText,
} from "@moduler/core/module";
import { z } from "@moduler/sdk";
import subscriptionsModule from "./index.ts";
import { MANAGE } from "./notices.ts";
import type { SubscriptionRenewals } from "./renewals.ts";
import type { Mandate, SubscriptionChanges, Subscriptions } from "./subscriptions.ts";

/** What the routes work with. */
interface Services extends Pick<CoreServices, "links" | "customers" | "carts"> {
  subscriptions: Subscriptions;
  renewals: SubscriptionRenewals;
  settings: { mandateVersion: string; noticeDays: number };
}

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

const agreementSchema = z.object({ cart_id: idText, mandate_text: longText });
const searchSchema = z.object({
  status: z.enum(["ACTIVE", "PAUSED", "CANCELLED"]).optional(),
  customer_id: idText.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** @param c A request. @param subscriptions The subscriptions. @param id One of them. @returns The answer that shows it, once it has changed. */
async function show(c: Request, subscriptions: Subscriptions, id: string): Promise<Response> {
  const [subscription] = await subscriptions.describe([await subscriptions.get(id)], localeOf(c));
  return c.json({ subscription });
}

/** Where the customers and the operators manage the subscriptions. */
export const routes: FeatureRoutes<Services> = {
  shop(app, own) {
    // With the link of an email: whoever has it may skip, cancel or pay, but reads no address.
    app.post("/link", async (c) => {
      const { token, action } = await readBody(c, linkSchema);
      const { subscriptions, renewals, links } = own(c);
      const id = links.verify(MANAGE, token);
      if (!id) throw notFound("This link is not valid any more");
      const subscription = await subscriptions.get(id);
      if (action === "pay") return c.json(await renewals.payNow(subscription));
      if (action !== "view") await subscriptions[action](subscription);
      return show(c, subscriptions, id);
    });
    app.use("/*", customersOnly);
    app.get("/", async (c) =>
      c.json({
        subscriptions: await own(c).subscriptions.list(c.var.customer.id, localeOf(c)),
      }),
    );
    // Whoever subscribes is signed in: the cart is theirs from now on.
    app.post("/agreement", async (c) => {
      const { cart_id, mandate_text } = await readBody(c, agreementSchema);
      const { carts, customers, settings } = own(c);
      await carts.setDetails(cart_id, {}, await customers.ownerOf(c.req.raw));
      const mandate: Mandate = {
        ...{ text: mandate_text, version: settings.mandateVersion },
        at: new Date().toISOString(),
      };
      await carts.choose(cart_id, subscriptionsModule.name, { ...mandate });
      return c.body(null, 204);
    });
    app.post("/:id", async (c) => {
      const body = await readBody(c, changeSchema);
      const { subscriptions } = own(c);
      const changes: SubscriptionChanges = {
        ...(body.interval_days && { intervalDays: body.interval_days }),
        ...(body.quantity && { quantity: body.quantity }),
        ...(body.address_id && { addressId: body.address_id }),
        ...(body.card_id && { cardId: body.card_id }),
      };
      await subscriptions.change(await subscriptions.get(idOf(c), c.var.customer.id), changes);
      return show(c, subscriptions, idOf(c));
    });
    app.post("/:id/:action", async (c) => {
      const action = ACTIONS.find((name) => name === c.req.param("action"));
      if (!action) throw notFound("Unknown action");
      const { subscriptions } = own(c);
      await subscriptions[action](await subscriptions.get(idOf(c), c.var.customer.id));
      return show(c, subscriptions, idOf(c));
    });
  },
  admin(app, own) {
    app.get("/", async (c) => {
      const { customer_id, status, ...page } = readQuery(c, searchSchema);
      const search = {
        ...page,
        ...(status && { status }),
        ...(customer_id && { customerId: customer_id }),
      };
      return c.json(await own(c).subscriptions.search(search));
    });
    // What an operator should know before they change what a product offers.
    app.get("/products/:id", async (c) => {
      const { subscriptions, settings } = own(c);
      return c.json({
        subscribers: await subscriptions.countFor(idOf(c)),
        notice_days: settings.noticeDays,
      });
    });
    app.post("/:id/cancel", async (c) => {
      const { subscriptions } = own(c);
      await subscriptions.cancel(await subscriptions.get(idOf(c)));
      return c.body(null, 204);
    });
  },
};

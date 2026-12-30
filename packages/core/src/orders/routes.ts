import { FULFILMENT_STAGES } from "@moduler/contracts";
import { z } from "zod";
import { slowDown } from "../accounts/guards.js";
import {
  type App,
  emailText,
  idOf,
  idText,
  pageQuery,
  readBody,
  readQuery,
  shortText,
  tokenText,
} from "../http.js";
import { limit } from "../limits.js";
import { notFound } from "../platform/errors.js";

/** An order is named by the link of an email, or by its number and its email. */
const lookupSchema = z.union([
  z.strictObject({ token: tokenText }),
  z.strictObject({ order_number: z.coerce.number().int().positive(), email: emailText }),
]);
const withdrawalSchema = z.strictObject({
  token: tokenText,
  name: shortText,
  email: emailText,
  items: z
    .array(z.strictObject({ id: idText, quantity: z.number().int().positive() }))
    .max(100)
    .optional(),
});

/** @param app Where the customers follow their orders, and withdraw from them. */
export function orderShopRoutes(app: App): void {
  app.post("/order-status", limit("lookup"), slowDown("lookup"), async (c) => {
    const body = await readBody(c, lookupSchema);
    const { orderStatus } = c.var.features;
    const order =
      "token" in body
        ? await orderStatus.byToken(body.token)
        : await orderStatus.byNumber(body.order_number, body.email);
    if (!order) throw notFound("No order matches");
    return c.json({ order });
  });
  app.post("/order-status/documents", limit("lookup"), async (c) => {
    const { token, number } = await readBody(
      c,
      z.strictObject({ token: tokenText, number: idText }),
    );
    const document = await c.var.features.orderStatus.document(token, number);
    if (!document) throw notFound("No document matches");
    return c.json({ document });
  });
  app.post("/withdrawals/lookup", limit("lookup"), slowDown("lookup"), async (c) => {
    const body = await readBody(c, lookupSchema);
    const { orderStatus, withdrawals } = c.var.features;
    const token =
      "token" in body
        ? body.token
        : (await orderStatus.byNumber(body.order_number, body.email))?.withdrawal.token;
    const form = token ? await withdrawals.open(token) : null;
    if (!form) throw notFound("No order matches");
    return c.json({ withdrawal: { ...form, token } });
  });
  app.post("/withdrawals", async (c) => {
    const { token, name, email, items } = await readBody(c, withdrawalSchema);
    const submittedAt = await c.var.features.withdrawals.submit(token, {
      ...{ customerName: name, confirmationEmail: email },
      ...(items && { items }),
    });
    if (!submittedAt) throw notFound("No order matches");
    return c.json({ submitted_at: submittedAt.toISOString() }, 201);
  });
}

/** @param app Where the operators change the orders. */
export function orderAdminRoutes(app: App): void {
  app.get("/orders", async (c) => {
    const schema = pageQuery.extend({
      status: z.enum(["OPEN", "CANCELLED"]).optional(),
      stage: z.enum(FULFILMENT_STAGES).optional(),
      customer_id: idText.optional(),
    });
    const { customer_id: customerId, ...search } = readQuery(c, schema);
    const query = { ...search, ...(customerId && { customerId }) };
    return c.json(await c.var.features.orderDesk.list(query));
  });
  app.get("/orders/:id", async (c) =>
    c.json({ order: await c.var.features.orderDesk.read(idOf(c)) }),
  );
  app.post("/orders/:id/cancel", async (c) => {
    await c.var.features.orderChanges.cancel(idOf(c), c.var.operator.id);
    return c.body(null, 204);
  });
  app.post("/orders/:id/settle", async (c) => {
    await c.var.features.settlement.settle(idOf(c));
    return c.body(null, 204);
  });
  app.post("/orders/:id/refunds", async (c) => {
    const schema = z.strictObject({
      amount: z.number().positive(),
      note: z.string().trim().max(500).optional(),
      /** The same for a second click. */
      key: idText,
    });
    const { amount, note, key } = await readBody(c, schema);
    const refund = { amount, note: note || null, key, by: c.var.operator.id };
    await c.var.features.orderChanges.refund(idOf(c), refund);
    return c.body(null, 201);
  });
}

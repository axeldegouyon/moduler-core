import { FULFILMENT_STAGES, type Tracking } from "@moduler/config";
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
  sendPdf,
  shortText,
  tokenText,
} from "../http.js";
import { limit } from "../limits.js";
import { notFound, unauthorized } from "../platform/errors.js";
import { OWN } from "../supply/index.js";
import { drawPackingSlip } from "./packing-slip.js";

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

/** @param app What the suppliers call. */
export function supplierHooks(app: App): void {
  app.post("/supplier", async (c) => {
    if (await c.var.features.progress.receive(await c.req.text(), c.req.header())) {
      return c.body(null, 200);
    }
    throw unauthorized("Unknown sender");
  });
}

const parcelSchema = z.strictObject({
  carrier: shortText,
  tracking_number: shortText,
  tracking_url: z.url({ protocol: /^https$/ }).optional(),
});
const lineSchema = z.strictObject({ id: idText, quantity: z.number().int().min(0).max(10_000) });
/** An order is cancelled on its own route: its money goes back too. */
const stages = FULFILMENT_STAGES.filter((stage) => stage !== "CANCELLED");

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
  app.get("/orders/:id/packing-slip", async (c) => {
    const { orders, config } = c.var.features;
    const order = await orders.read(idOf(c));
    const { name: storeName, timeZone } = config.identity;
    const slip = await drawPackingSlip({ order, storeName, timeZone });
    return sendPdf(c, `packing-slip-${order.number}.pdf`, slip);
  });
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
  app.post("/orders/:id/returns", async (c) => {
    const { items } = await readBody(c, z.strictObject({ items: z.array(lineSchema).max(100) }));
    const by = c.var.operator.id;
    const id = await c.var.features.orderChanges.requestReturn(idOf(c), items, { by });
    return c.json({ id }, 201);
  });
  app.post("/orders/:id/returns/:return_id/receive", async (c) => {
    const schema = z.strictObject({
      items: z.array(lineSchema).max(100).optional(),
      is_sellable: z.boolean().default(true),
    });
    const { items = null, is_sellable } = await readBody(c, schema);
    const about = { by: c.var.operator.id, isSellable: is_sellable };
    await c.var.features.orderChanges.receiveReturn(idOf(c), idOf(c, "return_id"), items, about);
    return c.body(null, 204);
  });
  app.delete("/orders/:id/returns/:return_id", async (c) => {
    await c.var.features.orderChanges.cancelReturn(idOf(c), idOf(c, "return_id"));
    return c.body(null, 204);
  });
  app.post("/orders/:id/stage", async (c) => {
    const schema = z.strictObject({ stage: z.enum(stages), parcel: parcelSchema.optional() });
    const { stage, parcel } = await readBody(c, schema);
    const { progress } = c.var.features;
    await progress.move(idOf(c), stage, parcel && toTracking(parcel), c.var.operator.id);
    return c.body(null, 204);
  });
  app.post("/orders/:id/parcels/:parcel_id", async (c) => {
    const parcel = toTracking(await readBody(c, parcelSchema));
    await c.var.features.progress.correctParcel(idOf(c), idOf(c, "parcel_id"), parcel);
    return c.body(null, 204);
  });
  app.get("/supplier-orders", async (c) => {
    const schema = pageQuery.extend({
      order_id: idText.optional(),
      /** Only those that wait for an operator. */
      queue: z.stringbool().default(false),
    });
    const { order_id: orderId, queue: isQueue, limit, offset } = readQuery(c, schema);
    const { orderDesk, suppliers } = c.var.features;
    const [found, supplier] = await Promise.all([
      orderDesk.atSupplier({ ...(orderId && { orderId }), isQueue, limit, offset }),
      suppliers.active(),
    ]);
    return c.json({ ...found, is_external: supplier.adapter_key !== OWN });
  });
  app.post("/supplier-orders/:id/placed", async (c) => {
    const { supplier_ref } = await readBody(c, z.strictObject({ supplier_ref: shortText }));
    await c.var.features.progress.placedByHand(idOf(c), supplier_ref, c.var.operator.id);
    return c.body(null, 204);
  });
}

/** @param parcel A parcel that an operator writes. @returns It, as the suppliers describe theirs. */
function toTracking(parcel: z.output<typeof parcelSchema>): Tracking {
  return {
    carrier: parcel.carrier,
    trackingNumber: parcel.tracking_number,
    ...(parcel.tracking_url && { trackingUrl: parcel.tracking_url }),
  };
}

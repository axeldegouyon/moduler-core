import { subjectIdSchema } from "@moduler/config";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import {
  type App,
  type AppEnv,
  emailText,
  idOf,
  idText,
  localeOf,
  readBody,
  readQuery,
  sendCsv,
  shortText,
} from "../http.js";
import { limit } from "../limits.js";
import { addDays, startOfDay } from "../platform/day.js";
import { forbidden, unauthorized } from "../platform/errors.js";

/** Whoever left a browser open must not lose their payouts: the last sign-in has to be recent. */
const RECENT_SIGN_IN_MS = 15 * 60_000;

/** Lets the signed-in affiliates in. */
const affiliatesOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await c.var.features.sessions.read(c.req.raw, "affiliate");
  if (!session) throw unauthorized("Sign in first");
  c.set("affiliateId", session.id);
  if (c.req.method !== "GET" && Date.now() - session.signedInAt.getTime() > RECENT_SIGN_IN_MS) {
    throw forbidden("Sign in again to change how you are paid");
  }
  await next();
};

/** @param app Where a visitor comes from an affiliate, and where the affiliates see what they earn. */
export function affiliateShopRoutes(app: App): void {
  app.get("/affiliates/:handle", limit("read", 20), async (c) => {
    const known = await c.var.features.affiliates.welcome(c.req.param("handle"));
    return c.json({ affiliate: known && { name: known.name, code: known.code } });
  });
  app.post("/attribution", async (c) => {
    const schema = z.object({
      cart_id: idText,
      handle: z.string().regex(/^[a-z0-9-]{1,64}$/),
      subject_id: subjectIdSchema,
    });
    const { cart_id, handle, subject_id } = await readBody(c, schema);
    const { affiliates, consents, carts } = c.var.features;
    if (await consents.allows({ subjectId: subject_id }, "MARKETING")) {
      const known = await affiliates.welcome(handle);
      if (known) await carts.attribute(cart_id, known.id);
    }
    // The same answer in every case, so that handles cannot be listed.
    return c.body(null, 204);
  });
  app.get("/affiliate-portal/me", affiliatesOnly, async (c) =>
    c.json(await c.var.features.affiliates.portal(c.var.affiliateId)),
  );
  app.post("/affiliate-portal/payout-method", limit("affiliate"), affiliatesOnly, async (c) => {
    const { provider, email } = await readBody(
      c,
      z.object({ provider: idText, email: emailText.optional() }),
    );
    const { payouts } = c.var.features;
    const method = { provider, ...(email && { email }) };
    return c.json(await payouts.choose(c.var.affiliateId, method, localeOf(c)));
  });
}

const affiliateSchema = z.strictObject({
  handle: z.string().regex(/^[a-z0-9-]{2,64}$/),
  display_name: shortText,
  contact_email: emailText,
  commission_rate: z.number().min(0).max(1).optional(),
  status: z.enum(["ACTIVE", "PAUSED", "CLOSED"]).optional(),
  /** The promotion codes that credit them. */
  codes: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
});
const commissionQuery = z.object({
  status: z.enum(["PENDING", "APPROVED", "VOIDED", "PAID"]).optional(),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  format: z.enum(["json", "csv"]).default("json"),
});

/** @param app Where the operators manage the affiliates and pay them. */
export function affiliateAdminRoutes(app: App): void {
  app.get("/affiliates", async (c) =>
    c.json({ affiliates: await c.var.features.affiliates.list() }),
  );
  app.post("/affiliates", async (c) => {
    const input = await readBody(c, affiliateSchema);
    return c.json({ id: await c.var.features.affiliates.save(null, input) }, 201);
  });
  app.post("/affiliates/:id", async (c) => {
    const changes = await readBody(c, affiliateSchema.partial());
    await c.var.features.affiliates.save(idOf(c), changes);
    return c.body(null, 204);
  });
  app.get("/commissions", async (c) => {
    const { status, month, format } = readQuery(c, commissionQuery);
    const { commissions, config } = c.var.features;
    const { timeZone } = config.identity;
    const first = month && `${month}-01`;
    const rows = await commissions.list({
      ...(status && { status }),
      ...(first && {
        from: startOfDay(timeZone, first),
        // The 32nd day is always in the next month.
        to: startOfDay(timeZone, `${addDays(first, 31).slice(0, 7)}-01`),
      }),
    });
    if (format === "csv") return sendCsv(c, `commissions-${month ?? "all"}.csv`, rows);
    return c.json({ commissions: rows });
  });
  app.post("/commissions/pay", async (c) => {
    const schema = z.strictObject({
      entry_ids: z.array(idText).min(1).max(1000),
      reference: shortText,
    });
    const { entry_ids, reference } = await readBody(c, schema);
    const { commissions } = c.var.features;
    return c.json({ payout: await commissions.payByHand(entry_ids, reference, c.var.operator.id) });
  });
  app.get("/payouts", async (c) => {
    const { payouts } = c.var.features;
    const providers = payouts.methods.map(({ name }) => name);
    return c.json({ payouts: await payouts.list(), providers });
  });
  app.post("/payouts", async (c) => {
    const schema = z.strictObject({ payout_ids: z.array(idText).min(1).max(500) });
    const { payout_ids } = await readBody(c, schema);
    const { payouts } = c.var.features;
    return c.json({ approved: await payouts.approve(payout_ids, c.var.operator.id) });
  });
  app.post("/payouts/run", async (c) =>
    c.json({ payout_ids: await c.var.features.payouts.prepare() }),
  );
}

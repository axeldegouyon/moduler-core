import {
  addDays,
  type Audience,
  type CoreServices,
  emailText,
  type FeatureRoutes,
  forbidden,
  idOf,
  idText,
  limit,
  localeOf,
  readBody,
  readQuery,
  type Request,
  sendCsv,
  shortText,
  signInRoutes,
  startOfDay,
  unauthorized,
} from "@moduler/core/module";
import { subjectIdSchema, z } from "@moduler/sdk";
import type { Affiliates } from "./affiliates.ts";
import type { Commissions } from "./commissions.ts";
import affiliatesModule from "./index.ts";
import type { Payouts } from "./payouts.ts";

/** What the routes work with. */
interface Services extends Pick<CoreServices, "sessions" | "consents" | "carts" | "config"> {
  affiliates: Affiliates;
  commissions: Commissions;
  payouts: Payouts;
  audience: Audience;
}

/** Whoever left a browser open must not lose their payouts: the last sign-in has to be recent. */
const RECENT_SIGN_IN_MS = 15 * 60_000;

const handleText = z.string().regex(/^[a-z0-9-]{1,64}$/);
const attributionSchema = z.object({
  cart_id: idText,
  handle: handleText,
  subject_id: subjectIdSchema,
});
const methodSchema = z.object({ provider: idText, email: emailText.optional() });
const affiliateSchema = z.strictObject({
  handle: z.string().regex(/^[a-z0-9-]{2,64}$/),
  display_name: shortText,
  contact_email: emailText,
  commission_rate: z.number().min(0).max(1).optional(),
  status: z.enum(["ACTIVE", "PAUSED", "CLOSED"]).optional(),
  /** The codes that credit them. */
  codes: z
    .array(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{1,62}$/))
    .max(20)
    .optional(),
});
const commissionQuery = z.object({
  status: z.enum(["PENDING", "APPROVED", "VOIDED", "PAID"]).optional(),
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
  format: z.enum(["json", "csv"]).default("json"),
});

const paySchema = z.strictObject({
  entry_ids: z.array(idText).min(1).max(1000),
  reference: shortText,
});
const approveSchema = z.strictObject({ payout_ids: z.array(idText).min(1).max(500) });

/** Where a visitor comes from an affiliate, and where they and the operators see what is earned. */
export const routes: FeatureRoutes<Services> = {
  shop(app, own) {
    const signedIn = async (c: Request) => {
      const session = await own(c).sessions.read(c.req.raw, own(c).audience.name);
      if (!session) throw unauthorized("Sign in first");
      return session;
    };
    signInRoutes(app, (c) => own(c).audience);
    app.get("/welcome/:handle", limit("read", 20), async (c) => {
      const known = await own(c).affiliates.welcome(c.req.param("handle"));
      return c.json({ affiliate: known && { name: known.name, code: known.code } });
    });
    app.post("/attribution", async (c) => {
      const { cart_id, handle, subject_id } = await readBody(c, attributionSchema);
      const { affiliates, consents, carts } = own(c);
      if (await consents.allows({ subjectId: subject_id }, "MARKETING")) {
        const known = await affiliates.welcome(handle);
        if (known) await carts.choose(cart_id, affiliatesModule.name, { id: known.id });
      }
      // The same answer in every case, so that handles cannot be listed.
      return c.body(null, 204);
    });
    app.get("/me", async (c) => c.json(await own(c).affiliates.portal((await signedIn(c)).id)));
    app.post("/me/payout-method", limit("affiliate"), async (c) => {
      const { id, signedInAt } = await signedIn(c);
      if (Date.now() - signedInAt.getTime() > RECENT_SIGN_IN_MS) {
        throw forbidden("Sign in again to change how you are paid");
      }
      const { provider, email } = await readBody(c, methodSchema);
      const method = { provider, ...(email && { email }) };
      return c.json(await own(c).payouts.choose(id, method, localeOf(c)));
    });
  },
  admin(app, own) {
    app.get("/", async (c) => c.json({ affiliates: await own(c).affiliates.list() }));
    app.post("/", async (c) => {
      const input = await readBody(c, affiliateSchema);
      return c.json({ id: await own(c).affiliates.save(null, input) }, 201);
    });
    app.get("/commissions", async (c) => {
      const { status, month, format } = readQuery(c, commissionQuery);
      const { commissions, config } = own(c);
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
      const { entry_ids, reference } = await readBody(c, paySchema);
      const { id } = c.var.operator;
      return c.json({ payout: await own(c).commissions.payByHand(entry_ids, reference, id) });
    });
    app.get("/payouts", async (c) => {
      const { payouts } = own(c);
      const providers = payouts.methods.map(({ name }) => name);
      return c.json({ payouts: await payouts.list(), providers });
    });
    app.post("/payouts", async (c) => {
      const { payout_ids } = await readBody(c, approveSchema);
      return c.json({ approved: await own(c).payouts.approve(payout_ids, c.var.operator.id) });
    });
    app.post("/payouts/run", async (c) => c.json({ payout_ids: await own(c).payouts.prepare() }));
    // Last: the names above are not those of an affiliate.
    app.post("/:id", async (c) => {
      const changes = await readBody(c, affiliateSchema.partial());
      await own(c).affiliates.save(idOf(c), changes);
      return c.body(null, 204);
    });
  },
};

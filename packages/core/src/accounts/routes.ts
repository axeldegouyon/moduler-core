import { getSignedCookie } from "hono/cookie";
import { z } from "zod";
import {
  type App,
  emailText,
  idOf,
  readBody,
  readQuery,
  type Request,
  shortText,
  textOf,
} from "../http.js";
import { limit } from "../limits.js";
import { notFound } from "../platform/errors.js";
import { recordSignIn, sameOriginOnly, slowDown } from "./guards.js";
import type { LogSearch } from "./logs.js";

const roleSchema = z.enum(["OWNER", "MANAGER", "SUPPORT"]);
const phoneText = z
  .string()
  .trim()
  .max(40)
  .nullish()
  .transform((text) => text || null);
const inviteSchema = z.object({
  email: emailText,
  name: shortText.optional(),
  phone: phoneText,
  role: roleSchema,
});
const changeSchema = z.object({
  email: emailText.optional(),
  name: shortText.optional(),
  phone: phoneText.optional(),
  role: roleSchema.optional(),
});
const dayText = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .transform((day) => new Date(day));
/** @param outcomes The results that a log knows. @returns What its page may ask. */
const searchSchema = (outcomes: [string, ...string[]]) =>
  z.object({
    q: z.string().trim().max(200).optional(),
    outcome: z.enum(outcomes).optional(),
    from: dayText.optional(),
    /** The last day, included. */
    to: dayText.transform((day) => new Date(day.getTime() + 86_400_000)).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  });

/** What the pages of the sign-in ask. Everything else that better-auth can do stays closed. */
const PASSWORD_SIGN_IN = "/auth/sign-in/email";
const OPEN = ["GET /auth/get-session", "POST /auth/sign-out"];
/** They ask for the password again: whoever took a session guesses it no faster than at the sign-in. */
const PASSWORD_AGAIN = [
  "/change-password",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
];

/**
 * Give a request to better-auth. Its body was already read, to count the attempts.
 *
 * @param c The request.
 * @returns The answer.
 */
async function handle(c: Request): Promise<Response> {
  const { method, headers, url } = c.req.raw;
  const { operators, environment } = c.var.features;
  const { pathname, search } = new URL(url);
  // It compares the address of the request with the one of the admin, which a proxy hides.
  return operators.auth.handler(
    new Request(new URL(pathname + search, environment.adminUrl), {
      method,
      headers,
      ...(method !== "GET" && { body: await c.req.text() }),
    }),
  );
}

/** @param app Where the operators sign in. */
export function authRoutes(app: App): void {
  app.use(sameOriginOnly);
  app.post("*", limit("auth"), async (c, next) => {
    await textOf(c);
    await next();
  });
  for (const route of OPEN) {
    const [method, path] = route.split(" ") as [string, string];
    app.on(method, path.slice("/auth".length), handle);
  }
  for (const path of PASSWORD_AGAIN) app.post(path, slowDown("sign-in"), handle);
  app.post(
    PASSWORD_SIGN_IN.slice("/auth".length),
    slowDown("sign-in", recordSignIn("PASSWORD")),
    handle,
  );
  for (const path of ["/two-factor/verify-totp", "/two-factor/verify-backup-code"]) {
    app.post(path, slowDown("sign-in"), async (c) => {
      const { operators } = c.var.features;
      const known = await operators.signedIn(c.req.raw.headers);
      const email = known?.operator.email ?? (await waitingEmail(c));
      const answer = await handle(c);
      if (known && !known.hasSecondFactor && answer.ok) {
        // The factor was just set up: a session that was opened without it must not gain by it.
        await operators.endOtherSessions(known.operator.id, cookiesOf(answer));
      }
      if (answer.status < 500) {
        await recordSignIn("SECOND_FACTOR")(c, answer.ok ? "SUCCEEDED" : "FAILED", email);
      }
      return answer;
    });
  }
  app.post("/request-password-reset", async (c) => {
    const { guard, operators } = c.var.features;
    const { email } = await readBody(c, z.object({ email: emailText }));
    const isAccepted = await guard.mayEmail(email);
    await recordSignIn("PASSWORD_RESET")(c, isAccepted ? "SUCCEEDED" : "DELAYED", email);
    if (isAccepted) await operators.auth.api.requestPasswordReset({ body: { email } });
    // The same answer for everybody: it never tells who has an account.
    return c.body(null, 202);
  });
  app.post("/reset-password", slowDown("sign-in"), async (c) => {
    const answer = await handle(c);
    if (answer.status < 500) {
      await recordSignIn("PASSWORD_CHANGE")(c, answer.ok ? "SUCCEEDED" : "FAILED");
    }
    return answer;
  });
}

/** @param answer An answer that opens a session. @returns The headers of the request that follows it. */
function cookiesOf({ headers }: Response): Headers {
  const cookies = headers.getSetCookie().map((cookie) => cookie.split(";")[0]);
  return new Headers({ cookie: cookies.join("; ") });
}

/** @param c A request with a second factor. @returns Who has just given their password. */
async function waitingEmail(c: Request): Promise<string | undefined> {
  const { operators } = c.var.features;
  const { secret, createAuthCookie } = await operators.auth.$context;
  const identifier = await getSignedCookie(c, secret, createAuthCookie("two_factor").name);
  return identifier ? operators.waitingFor(identifier) : undefined;
}

/** @param app The admin: the team and its logs. */
export function accountAdminRoutes(app: App): void {
  app.get("/accounts/me", async (c) => {
    const { id, email, name, role } = c.var.operator;
    const { config } = c.var.features;
    const session = await c.var.features.operators.signedIn(c.req.raw.headers);
    return c.json({
      operator: { id, email, name, role },
      has_second_factor: session?.hasSecondFactor ?? false,
      access: Object.fromEntries(c.var.features.access),
      store: { name: config.identity.name, default_locale: config.defaultLocale },
    });
  });
  app.post("/accounts/me", async (c) => {
    const { name } = await readBody(c, z.object({ name: shortText }));
    const { id } = c.var.operator;
    await c.var.features.operators.change(id, { name }, id);
    return c.body(null, 204);
  });
  app.get("/accounts", async (c) => c.json({ accounts: await c.var.features.operators.list() }));
  app.post("/accounts", async (c) => {
    const person = await readBody(c, inviteSchema);
    await c.var.features.operators.invite(person, c.var.operator.id);
    c.set("changes", [`email: ${person.email}`, `role: ${person.role}`]);
    return c.body(null, 201);
  });
  app.post("/accounts/:id", async (c) => {
    const changes = await readBody(c, changeSchema);
    const { operators } = c.var.features;
    c.set("changes", await operators.change(idOf(c), changes, c.var.operator.id));
    return c.body(null, 204);
  });
  app.post("/accounts/:id/resend", async (c) => {
    await c.var.features.operators.resend(idOf(c));
    return c.body(null, 204);
  });
  app.delete("/accounts/:id", async (c) => {
    await c.var.features.operators.remove(idOf(c), c.var.operator.id);
    return c.body(null, 204);
  });
  app.get("/logs/:log", async (c) => {
    const { logs } = c.var.features;
    if (c.req.param("log") === "changes") {
      const search = readQuery(c, searchSchema(["DONE", "REFUSED", "FAILED"])) as LogSearch;
      return c.json(await logs.findChanges(search));
    }
    if (c.req.param("log") !== "sign-ins") throw notFound("Unknown log");
    const search = readQuery(c, searchSchema(["SUCCEEDED", "FAILED", "DELAYED"])) as LogSearch;
    return c.json(await logs.findSignIns(search));
  });
}

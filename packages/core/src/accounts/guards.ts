import { setTimeout as sleep } from "node:timers/promises";
import type { MiddlewareHandler } from "hono";
import { type AppEnv, ipOf, originOf, type Request } from "../http.js";
import { forbidden, unauthorized } from "../platform/errors.js";
import { changedFields, describeChange } from "./admin-change.js";
import type { AuthEntry } from "./logs.js";
import { isAllowed } from "./permissions.js";
import type { Attempt, GuardedArea } from "./throttle.js";

const OWN_PROFILE = "/admin/accounts/me";
/** What a screen may ask before the second factor is set up. */
const isOpen = (c: Request) => c.req.method === "GET" && c.req.path === OWN_PROFILE;

/**
 * Refuses a request that another site makes with the cookie of an operator.
 *
 * @param c The request.
 * @param next What follows.
 */
export const sameOriginOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  const origin = c.req.header("origin");
  if (c.req.method !== "GET" && c.req.method !== "HEAD" && origin) {
    if (origin !== new URL(c.var.features.environment.adminUrl).origin) {
      throw forbidden("This request comes from another site");
    }
  }
  await next();
};

/** Lets the operators in: a session, then a second factor, then a role that gives access. */
export const operatorsOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await c.var.features.operators.signedIn(c.req.raw.headers);
  if (!session) throw unauthorized("Sign in first");
  c.set("operator", session.operator);
  if (!session.hasSecondFactor && !isOpen(c)) {
    throw forbidden("Set up a second factor in your profile, then sign in again");
  }
  if (!isAllowed(session.operator.role, c.req.method, c.req.path, c.var.features.access)) {
    throw forbidden("Your role does not give access to this");
  }
  await next();
};

/** Writes down each change, and each one that was refused, with who asked for it. */
export const recordChanges: MiddlewareHandler<AppEnv> = async (c, next) => {
  const change = describeChange(c.req.method, c.req.path);
  await next();
  const { operator } = c.var;
  if (!change || !operator) return;
  const { status } = c.res;
  await c.var.features.logs.recordChange({
    actor_type: "user",
    actor_id: operator.id,
    actor_email: operator.email,
    action: change.action,
    resource_id: change.resourceId,
    changes: c.var.changes ?? changedFields(await bodyOf(c)),
    outcome: status < 400 ? "DONE" : status === 401 || status === 403 ? "REFUSED" : "FAILED",
  });
};

/** @param c A request. @returns Its body, when it is JSON. */
async function bodyOf(c: Request): Promise<unknown> {
  if (!c.req.header("content-type")?.includes("json")) return undefined;
  try {
    return JSON.parse(await c.req.text());
  } catch {
    return undefined;
  }
}

/**
 * Slow down whoever guesses.
 *
 * @param area What they may guess.
 * @param onEnd Writes the result down.
 * @returns What counts the attempts, and refuses those that come too fast.
 */
export function slowDown(
  area: GuardedArea,
  onEnd?: (c: Request, outcome: AuthEntry["outcome"], email?: string) => Promise<void>,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const { guard } = c.var.features;
    const { email } = ((await bodyOf(c)) ?? {}) as { email?: unknown };
    const attempt: Attempt = {
      area,
      ip: ipOf(c),
      ...(typeof email === "string" && { email }),
    };
    const { refusedForSeconds, holdSeconds } = await guard.enter(attempt);
    if (refusedForSeconds > 0) {
      await onEnd?.(c, "DELAYED", attempt.email);
      const minutes = Math.ceil(refusedForSeconds / 60);
      const wait =
        refusedForSeconds < 60
          ? `${refusedForSeconds} seconds`
          : `${minutes} minute${minutes > 1 ? "s" : ""}`;
      c.header("retry-after", String(refusedForSeconds));
      return c.json({ type: "too_many_requests", message: `Try again in ${wait}` }, 429);
    }
    if (holdSeconds > 0) await sleep(holdSeconds * 1000);
    await next();
    // Before the answer leaves, so that the next attempt already counts this one.
    const { status } = c.res;
    const hasFailed = status >= 400 && status < 500;
    if (!hasFailed) await guard.release(attempt);
    if (status < 500) await onEnd?.(c, hasFailed ? "FAILED" : "SUCCEEDED", attempt.email);
    return undefined;
  };
}

/** @param method How they sign in. @returns Writes the result of a sign-in of the admin down. */
export function recordSignIn(method: AuthEntry["method"]) {
  return async (c: Request, outcome: AuthEntry["outcome"], email?: string): Promise<void> => {
    await c.var.features.logs.recordSignIn({
      ...{ actor_type: "user", method, outcome },
      ...(email && { email }),
      ...originOf(c),
    });
  };
}

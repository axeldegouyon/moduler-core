import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../http.js";
import { unauthorized } from "../platform/errors.js";

/** Lets the signed-in customers in. */
export const customersOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  const customer = await c.var.features.customers.signedIn(c.req.raw);
  if (!customer) throw unauthorized("Sign in first");
  c.set("customer", customer);
  await next();
};

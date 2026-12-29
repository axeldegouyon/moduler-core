import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv, Request } from "./http.js";
import { ipOf } from "./http.js";
import { safeEqual } from "./platform/crypto.js";
import { unauthorized } from "./platform/errors.js";
import { networkOf } from "./platform/network.js";

/** Carries the secret of the storefront, which reads pages for every visitor at once. */
const STOREFRONT_HEADER = "x-moduler-storefront";
export const MEGABYTE = 1024 * 1024;

/** @param c A request. @returns Whether the storefront makes it for itself. */
export function isStorefront(c: Request): boolean {
  const secret = c.var.features.environment.storefrontSecret;
  const given = c.req.header(STOREFRONT_HEADER);
  return Boolean(secret && given && safeEqual(given, secret));
}

/** Refuses whoever is not the storefront. */
export const storefrontOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!isStorefront(c)) throw unauthorized("Unauthorized");
  await next();
};

/**
 * Limit the requests of an address.
 *
 * @param group What is counted together.
 * @param factor How many times the limit of the settings.
 * @returns What refuses the ones above it. The storefront itself is never refused.
 */
export function limit(group: string, factor = 1): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const { config, limiter } = c.var.features;
    const key = `${group}:${networkOf(ipOf(c))}`;
    if (
      isStorefront(c) ||
      (await limiter.accept(key, config.security.requestsPerMinute * factor))
    ) {
      return next();
    }
    c.header("retry-after", "60");
    return c.json({ type: "too_many_requests", message: "Try again in a minute" }, 429);
  };
}

/** @param megabytes What a request may weigh. @returns What refuses a larger one. */
export const maxBody = (megabytes: number): MiddlewareHandler =>
  bodyLimit({
    maxSize: megabytes * MEGABYTE,
    onError: (c) => c.json({ type: "invalid", message: "The request is too large" }, 413),
  });

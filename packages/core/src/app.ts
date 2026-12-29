import { mkdirSync } from "node:fs";
import { serveStatic } from "@hono/node-server/serve-static";
import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { sql } from "kysely";
import { operatorsOnly, recordChanges, sameOriginOnly } from "./accounts/guards.js";
import { accountAdminRoutes, authRoutes } from "./accounts/routes.js";
import { adminPages } from "./admin-pages.js";
import { affiliateAdminRoutes, affiliateShopRoutes } from "./affiliates/routes.js";
import { alertAdminRoutes } from "./alerts/routes.js";
import { cartShopRoutes } from "./cart/routes.js";
import { catalogAdminRoutes } from "./catalog/admin-routes.js";
import { catalogShopRoutes } from "./catalog/routes.js";
import { checkoutShopRoutes, paymentHooks } from "./checkout/routes.js";
import { customerAdminRoutes, customerShopRoutes } from "./customers/routes.js";
import { disputeAdminRoutes } from "./disputes/routes.js";
import { emailAdminRoutes } from "./emails/routes.js";
import type { Features, Platform } from "./features.js";
import { type App, type AppEnv, newApp, readableOnly } from "./http.js";
import { invoiceAdminRoutes } from "./invoices/routes.js";
import { limit, maxBody } from "./limits.js";
import { marketingShopRoutes } from "./marketing/routes.js";
import { MEDIA_BODY, mediaAdminRoutes } from "./media/routes.js";
import { ARCHIVE_BODY, cdnRoutes, moduleAdminRoutes } from "./modules/routes.js";
import { orderAdminRoutes, orderShopRoutes, supplierHooks } from "./orders/routes.js";
import { pageAdminRoutes, pageShopRoutes } from "./pages/routes.js";
import { isBrokenLink } from "./platform/database.js";
import { StoreError } from "./platform/errors.js";
import { LocalFiles } from "./platform/files.js";
import { priceAdminRoutes } from "./prices/routes.js";
import { privacyShopRoutes } from "./privacy/routes.js";
import { promotionAdminRoutes } from "./promotions/routes.js";
import { reportingAdminRoutes } from "./reporting/routes.js";
import { reviewAdminRoutes, REVIEWS_BODY, reviewShopRoutes } from "./reviews/routes.js";
import { searchAdminRoutes } from "./search/routes.js";
import { settingsAdminRoutes } from "./settings/routes.js";
import { shopAdminRoutes, shopRoutes } from "./shop/routes.js";
import { stockAdminRoutes } from "./stock/routes.js";
import { subscriptionAdminRoutes, subscriptionShopRoutes } from "./subscriptions/routes.js";
import { supplyAdminRoutes } from "./supply/routes.js";
import { webhookAdminRoutes } from "./webhooks/routes.js";

/** What a request may weigh, in megabytes. */
const MAX_BODY = 1;
const MAX_ADMIN_BODY = 8;
const IS_CART = /^\/store\/carts(\/|$)/;
/** The few that carry files. The first part of their address that matches gives their limit. */
const LARGE_BODIES: Readonly<Record<string, number>> = {
  "/store/reviews": REVIEWS_BODY,
  "/admin/packages/archive": ARCHIVE_BODY,
  "/admin/media": MEDIA_BODY,
};

/**
 * Put together the HTTP routes of the store.
 *
 * @param features The services of the moment.
 * @param platform What they rely on.
 * @returns The routes.
 */
export function buildApp(features: () => Features, platform: Platform): App {
  const { db, logger, files } = platform;
  const app = newApp();
  app.onError((error, c) => {
    if (error instanceof StoreError) {
      return c.json({ type: error.type, message: error.message }, error.status);
    }
    if (error instanceof HTTPException) return error.getResponse();
    if (isBrokenLink(error)) {
      // The page was read before somebody else deleted what it names.
      logger.warn(error.message);
      const message = "Something named here does not exist any more, or is still in use";
      return c.json({ type: "conflict", message }, 409);
    }
    logger.error(error, { method: c.req.method, path: c.req.path });
    return c.json({ type: "unexpected", message: "An unexpected error happened" }, 500);
  });
  app.use(readableOnly);
  app.notFound((c) => c.json({ type: "not_found", message: "Not found" }, 404));
  app.get("/health", async (c) => {
    await sql`select 1`.execute(db);
    return c.text("OK");
  });
  if (files instanceof LocalFiles) {
    mkdirSync(files.folder, { recursive: true });
    app.get(
      "/static/*",
      serveStatic({
        root: files.folder,
        rewriteRequestPath: (path) => path.replace(/^\/static/, ""),
        onFound: (_path, c) => {
          c.header("cache-control", "public, max-age=31536000, immutable");
          // Whatever the file holds, a browser only shows it as a picture.
          c.header("x-content-type-options", "nosniff");
        },
      }),
    );
  }
  adminPages(app, files.url);
  app.use(async (c, next) => {
    c.set("features", features());
    c.set("latest", async () => {
      await platform.settings.refresh();
      return features();
    });
    await next();
  });
  app.use("*", bodyLimits());
  app.route("/store", buildShop());
  app.route("/hooks", buildHooks());
  app.route("/auth", buildSignIn());
  app.route("/admin", buildAdmin());
  return app;
}

/** @returns What refuses a request that weighs too much. */
function bodyLimits(): MiddlewareHandler<AppEnv> {
  const [usual, admin] = [maxBody(MAX_BODY), maxBody(MAX_ADMIN_BODY)];
  const large = new Map(Object.entries(LARGE_BODIES).map(([path, size]) => [path, maxBody(size)]));
  return (c, next) => {
    const own = large.get(c.req.path) ?? (c.req.path.startsWith("/admin/") ? admin : usual);
    return own(c, next);
  };
}

/** @returns What the storefront calls. */
function buildShop(): App {
  const shop = newApp();
  // The carts have limits of their own: a customer changes theirs often.
  const forms = limit("forms", 2);
  shop.on(["POST", "DELETE"], "*", (c, next) =>
    IS_CART.test(c.req.path) ? next() : forms(c, next),
  );
  for (const addRoutes of [
    catalogShopRoutes,
    cartShopRoutes,
    checkoutShopRoutes,
    customerShopRoutes,
    orderShopRoutes,
    subscriptionShopRoutes,
    affiliateShopRoutes,
    reviewShopRoutes,
    pageShopRoutes,
    shopRoutes,
    marketingShopRoutes,
    privacyShopRoutes,
    cdnRoutes,
  ]) {
    addRoutes(shop);
  }
  return shop;
}

/** @returns What the payment providers and the suppliers call. Each one signs its messages. */
function buildHooks(): App {
  const hooks = newApp();
  paymentHooks(hooks);
  supplierHooks(hooks);
  return hooks;
}

/** @returns Where the operators sign in. */
function buildSignIn(): App {
  const signIn = newApp();
  authRoutes(signIn);
  return signIn;
}

/** @returns What the admin calls. */
function buildAdmin(): App {
  const admin = newApp();
  admin.use(sameOriginOnly, recordChanges, operatorsOnly);
  for (const addRoutes of [
    accountAdminRoutes,
    alertAdminRoutes,
    searchAdminRoutes,
    orderAdminRoutes,
    disputeAdminRoutes,
    invoiceAdminRoutes,
    customerAdminRoutes,
    subscriptionAdminRoutes,
    reviewAdminRoutes,
    catalogAdminRoutes,
    priceAdminRoutes,
    stockAdminRoutes,
    promotionAdminRoutes,
    affiliateAdminRoutes,
    supplyAdminRoutes,
    reportingAdminRoutes,
    pageAdminRoutes,
    shopAdminRoutes,
    mediaAdminRoutes,
    emailAdminRoutes,
    webhookAdminRoutes,
    moduleAdminRoutes,
    settingsAdminRoutes,
  ]) {
    addRoutes(admin);
  }
  return admin;
}

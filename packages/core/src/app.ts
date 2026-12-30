import { mkdirSync } from "node:fs";
import { serveStatic } from "@hono/node-server/serve-static";
import type { MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { sql } from "kysely";
import { operatorsOnly, recordChanges, sameOriginOnly } from "./accounts/guards.js";
import { accountAdminRoutes, authRoutes } from "./accounts/routes.js";
import { adminPages } from "./admin-pages.js";
import { alertAdminRoutes } from "./alerts/routes.js";
import { cartShopRoutes } from "./cart/routes.js";
import { catalogAdminRoutes } from "./catalog/admin-routes.js";
import { catalogShopRoutes } from "./catalog/routes.js";
import { checkoutShopRoutes, paymentHooks } from "./checkout/routes.js";
import { customerAdminRoutes, customerShopRoutes } from "./customers/routes.js";
import { disputeAdminRoutes } from "./disputes/routes.js";
import { emailAdminRoutes } from "./emails/routes.js";
import type { Features, Platform } from "./features.js";
import { type App, type AppEnv, newApp, readableOnly, type Request } from "./http.js";
import { invoiceAdminRoutes } from "./invoices/routes.js";
import type { InstalledFeature } from "./kernel/index.js";
import { limit, maxBody } from "./limits.js";
import { marketingShopRoutes } from "./marketing/routes.js";
import { MEDIA_BODY, mediaAdminRoutes } from "./media/routes.js";
import { ARCHIVE_BODY, cdnRoutes, moduleAdminRoutes } from "./modules/routes.js";
import { orderAdminRoutes, orderShopRoutes } from "./orders/routes.js";
import { pageAdminRoutes, pageShopRoutes } from "./pages/routes.js";
import { isBrokenLink } from "./platform/database.js";
import { notFound, StoreError } from "./platform/errors.js";
import { LocalFiles } from "./platform/files.js";
import { priceAdminRoutes } from "./prices/routes.js";
import { privacyShopRoutes } from "./privacy/routes.js";
import { searchAdminRoutes } from "./search/routes.js";
import { settingsAdminRoutes } from "./settings/routes.js";
import { shopAdminRoutes, shopRoutes } from "./shop/routes.js";
import { webhookAdminRoutes } from "./webhooks/routes.js";

/** What a request may weigh, in megabytes. */
const MAX_BODY = 1;
const MAX_ADMIN_BODY = 8;
const IS_CART = /^\/store\/carts(\/|$)/;
/** The few that carry files. The first part of their address that matches gives their limit. */
const LARGE_BODIES: Readonly<Record<string, number>> = {
  "/admin/packages/archive": ARCHIVE_BODY,
  "/admin/media": MEDIA_BODY,
};

/**
 * Put together the HTTP routes of the store.
 *
 * @param features The services of the moment.
 * @param platform What they rely on.
 * @param adminFolder The build of the admin, if there is one.
 * @returns The routes.
 */
export function buildApp(features: () => Features, platform: Platform, adminFolder?: string): App {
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
  adminPages(app, files.url, adminFolder);
  app.use(async (c, next) => {
    c.set("features", features());
    c.set("latest", async () => {
      await platform.settings.refresh();
      return features();
    });
    await next();
  });
  const { installed } = platform;
  app.use("*", bodyLimits(installed));
  app.route("/store", buildShop(installed));
  app.route("/hooks", buildHooks(installed));
  app.route("/auth", buildSignIn());
  app.route("/admin", buildAdmin(installed));
  return app;
}

type Installed = readonly InstalledFeature[];

/** @param installed The features. @returns What refuses a request that weighs too much. */
function bodyLimits(installed: Installed): MiddlewareHandler<AppEnv> {
  const [usual, admin] = [maxBody(MAX_BODY), maxBody(MAX_ADMIN_BODY)];
  const sizes = [LARGE_BODIES, ...installed.map(({ server }) => server.routes?.bodies ?? {})];
  const large = new Map(
    sizes.flatMap(Object.entries<number>).map(([path, size]) => [path, maxBody(size)]),
  );
  return (c, next) => {
    const own = large.get(c.req.path) ?? (c.req.path.startsWith("/admin/") ? admin : usual);
    return own(c, next);
  };
}

/**
 * Add the routes of the features. Each one has a folder of its own, so none can take the address of
 * another, or of the core.
 *
 * @param app Where they go.
 * @param installed The features.
 * @param part Who calls them.
 */
function addFeatures(app: App, installed: Installed, part: "shop" | "admin" | "hooks"): void {
  for (const { folder, server } of installed) {
    const addRoutes = server.routes?.[part];
    if (!addRoutes) continue;
    const own = newApp();
    const featureOf = (c: Request) => c.var.features.installed.get(folder);
    own.use(async (c, next) => {
      if (!featureOf(c)?.isActive) throw notFound(`This store does not use ${folder}`);
      await next();
    });
    addRoutes(own, (c) => featureOf(c)!.parts.services);
    app.route(`/${folder}`, own);
  }
}

/** @param installed The features. @returns What the storefront calls. */
function buildShop(installed: Installed): App {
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
    pageShopRoutes,
    shopRoutes,
    marketingShopRoutes,
    privacyShopRoutes,
    cdnRoutes,
  ]) {
    addRoutes(shop);
  }
  addFeatures(shop, installed, "shop");
  return shop;
}

/**
 * @param installed The features.
 * @returns What the payment providers and the services of the features call. Each one signs its messages.
 */
function buildHooks(installed: Installed): App {
  const hooks = newApp();
  paymentHooks(hooks);
  addFeatures(hooks, installed, "hooks");
  return hooks;
}

/** @returns Where the operators sign in. */
function buildSignIn(): App {
  const signIn = newApp();
  authRoutes(signIn);
  return signIn;
}

/** @param installed The features. @returns What the admin calls. */
function buildAdmin(installed: Installed): App {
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
    catalogAdminRoutes,
    priceAdminRoutes,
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
  addFeatures(admin, installed, "admin");
  return admin;
}

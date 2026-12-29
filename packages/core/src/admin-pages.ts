import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import type { App } from "./http.js";

/** Where the build of the admin is: beside the compiled files of the core. */
const FOLDER = fileURLToPath(new URL("./admin", import.meta.url));
/**
 * The admin runs its own scripts only, and no other site may show it in a frame.
 * The pictures are at the address of the store or on a CDN. The windows place themselves with
 * styles in the page.
 */
const policyOf = (filesUrl: string): string =>
  [
    "default-src 'self'",
    `img-src 'self' https: data: blob: ${new URL(filesUrl).origin}`,
    "style-src 'self' 'unsafe-inline'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

/**
 * Serve the pages of the admin at `/app`.
 *
 * @param app The routes of the store.
 * @param filesUrl Where the pictures are read.
 * @param folder The build of the admin. Without one, such as in a test, there is no admin.
 */
export function adminPages(app: App, filesUrl: string, folder: string = FOLDER): void {
  const index = join(folder, "index.html");
  if (!existsSync(index)) return;
  const page = readFileSync(index, "utf8");
  const policy = policyOf(filesUrl);
  app.use("/app/*", async (c, next) => {
    await next();
    c.header("content-security-policy", policy);
    c.header("x-content-type-options", "nosniff");
    c.header("referrer-policy", "same-origin");
  });
  const file = (cacheControl: string) =>
    serveStatic({
      root: folder,
      rewriteRequestPath: (path) => path.replace(/^\/app/, ""),
      onFound: (_path, c) => c.header("cache-control", cacheControl),
    });
  // The name of a script changes with what it holds.
  app.get("/app/assets/*", file("public, max-age=31536000, immutable"));
  app.get("/app/icon.svg", file("public, max-age=3600"));
  // A script of an older version that is gone must not answer with a page.
  app.get("/app/assets/*", (c) => c.notFound());
  // The browser itself finds the page of each address.
  app.get("/app/*", (c) => c.html(page, 200, { "cache-control": "no-cache" }));
  app.get("/", (c) => c.redirect("/app"));
}

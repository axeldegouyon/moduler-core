import { createHash } from "node:crypto";
import { CdnError, MODULE_FAMILIES } from "@moduler/contracts";
import { z } from "zod";
import { type App, parseInput, readBody, type Request, shortText } from "../http.js";
import { storefrontOnly } from "../limits.js";
import { type PackagesRequest, packagesRequestSchema } from "./packages.js";

/** What a request with an archive may weigh, in megabytes: 10, written as text. */
export const ARCHIVE_BODY = 14;

const moduleSchema = z.object({
  family: z.enum(MODULE_FAMILIES),
  name: z.string().regex(/^[a-z][a-zA-Z0-9]{0,63}$/),
});
const accountSchema = z.strictObject({
  is_active: z.boolean(),
  settings: z.record(z.string().max(64), z.unknown()).default({}),
  secrets: z.record(z.string().max(64), z.string().max(4000)).default({}),
});

/** @param c A request. @returns The module that its address names. */
const moduleOf = (c: Request) => parseInput(moduleSchema, c.req.param());

/** @param app Where the owners choose what the store works with. */
export function moduleAdminRoutes(app: App): void {
  app.get("/modules", async (c) => c.json({ modules: await c.var.features.modules.list() }));
  app.post("/modules/:family/:name", async (c) => {
    const { family, name } = moduleOf(c);
    const account = await readBody(c, accountSchema);
    const { modules } = c.var.features;
    c.set("changes", await modules.save(family, name, account, c.var.operator.id));
    return c.body(null, 204);
  });
  app.post("/modules/:family/:name/prepare", async (c) => {
    const { family, name } = moduleOf(c);
    return c.json(await c.var.features.modules.prepare(family, name));
  });

  app.get("/packages", async (c) => c.json(await c.var.features.packages.view()));
  app.post("/packages", async (c) => {
    const request = await readBody(c, packagesRequestSchema);
    c.set("changes", describe(request));
    await c.var.features.packages.ask(request);
    return c.body(null, 202);
  });
  app.post("/packages/archive", async (c) => {
    const { name, content } = await readBody(
      c,
      z.strictObject({ name: shortText, content: z.base64() }),
    );
    const archive = Buffer.from(content, "base64");
    // Nobody signed it: the log says which file it was.
    const about = `${name} (sha256 ${createHash("sha256").update(archive).digest("hex")})`;
    c.set("changes", [about]);
    const id = await c.var.features.packages.keepArchive(archive);
    c.set("changes", [`${about}: ${id}`]);
    return c.json({ id }, 201);
  });
}

/** @param request What an owner asks. @returns It, for the log. */
function describe(request: PackagesRequest): string[] {
  if (request.action === "check") return ["check for new versions"];
  if (request.action === "automatic") return [`automatic updates: ${request.isOn ? "on" : "off"}`];
  return request.tasks.map((task) => {
    if ("archive" in task) return `install the archive ${task.archive}`;
    const withData = "withData" in task && task.withData ? " with the data" : "";
    return `${task.action} ${task.name}${withData}`;
  });
}

const addresses = z.array(z.string().startsWith("/").max(2000)).max(20_000);
const outdatedSchema = z.strictObject({
  pages: z.union([z.literal("all"), z.strictObject({ paths: addresses, prefixes: addresses })]),
});

/**
 * @param app Where the storefront asks the CDN to forget pages, once it has drawn them again. The
 *   keys of the CDN stay here.
 */
export function cdnRoutes(app: App): void {
  app.post("/cdn", storefrontOnly, async (c) => {
    const { pages } = await readBody(c, outdatedSchema);
    try {
      await c.var.features.cdn.purge(pages);
      return c.body(null, 204);
    } catch (error) {
      if (!(error instanceof CdnError)) throw error;
      // The storefront tries again later when it is only a matter of time.
      return c.json({ type: "cdn", message: error.message }, error.isTemporary ? 503 : 422);
    }
  });
}

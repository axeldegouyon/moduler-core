import { z } from "zod";
import type { PathKind } from "../addresses/index.js";
import { type App, idOf, idText, localeOf, readQuery } from "../http.js";
import { limit } from "../limits.js";
import { notFound } from "../platform/errors.js";

const KINDS: Readonly<Record<string, PathKind>> = {
  products: "PRODUCT",
  categories: "CATEGORY",
  pages: "PAGE",
};
/** The most products that a list gives at once. */
const MAX_PRODUCTS = 100;

const listSchema = z.object({
  category: idText.optional(),
  /** Several ids, separated by commas. */
  ids: z
    .string()
    .transform((text) => text.split(",").filter(Boolean))
    .pipe(z.array(idText).max(MAX_PRODUCTS))
    .optional(),
  limit: z.coerce.number().int().min(1).max(MAX_PRODUCTS).default(24),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
const addressesSchema = z.object({
  after: z.union([idText, z.literal("")]).default(""),
  limit: z.coerce.number().int().min(1).max(1_000).default(500),
});

/** @param app Where the storefront reads the catalog. */
export function catalogShopRoutes(app: App): void {
  for (const path of ["/products", "/products/*", "/categories", "/addresses/*"]) {
    app.use(path, limit("read", 20));
  }
  app.get("/products", async (c) => {
    const query = readQuery(c, listSchema);
    return c.json(await c.var.features.shopCatalog.list(localeOf(c), query));
  });
  app.get("/products/best-sellers", async (c) =>
    c.json({ products: await c.var.features.shopCatalog.bestSellers() }),
  );
  app.get("/products/addresses", async (c) => {
    const { after, limit: count } = readQuery(c, addressesSchema);
    return c.json(await c.var.features.shopCatalog.listAddresses(after, count));
  });
  app.get("/products/by-handle/:id", async (c) => {
    const { shopCatalog } = c.var.features;
    const product = await shopCatalog.product({ handle: idOf(c) }, localeOf(c));
    if (!product) throw notFound("Unknown product");
    return c.json(product);
  });
  app.get("/products/:id", async (c) => {
    const { shopCatalog } = c.var.features;
    const product = await shopCatalog.product({ id: idOf(c) }, localeOf(c));
    if (!product) throw notFound("Unknown product");
    return c.json(product);
  });
  app.get("/products/:id/stock", async (c) =>
    c.json({ stock: await c.var.features.shopCatalog.stock(idOf(c)) }),
  );
  app.get("/categories", async (c) =>
    c.json({ categories: await c.var.features.shopCatalog.categories(localeOf(c)) }),
  );
  app.get("/addresses/:kind/:path", async (c) => {
    const kind = KINDS[c.req.param("kind")];
    if (!kind) throw notFound("Unknown kind of address");
    const { addresses } = c.var.features;
    return c.json({ found: await addresses.locate(kind, c.req.param("path"), localeOf(c)) });
  });
}

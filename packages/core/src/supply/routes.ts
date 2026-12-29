import { countryCodeSchema, currencyCodeSchema } from "@moduler/config";
import { z } from "zod";
import {
  type App,
  idOf,
  idText,
  parseInput,
  readBody,
  readCsv,
  readQuery,
  shortText,
} from "../http.js";
import { ownRatesSchema } from "./own-rates.js";

const supplierSchema = z.strictObject({
  name: shortText,
  ship_from_country: countryCodeSchema,
  settings: z.record(z.string().max(64), z.unknown()).default({}),
  secrets: z.record(z.string().max(64), z.string().max(4000)).default({}),
});
const productSchema = z.strictObject({
  sku: shortText,
  /** The same as the SKU of the store when it is missing. */
  supplier_sku: shortText.optional(),
  unit_cost: z.coerce.number().nonnegative(),
  currency_code: currencyCodeSchema,
  stock: z
    .union([z.literal("").transform(() => null), z.coerce.number().int().min(0)])
    .nullable()
    .default(null),
});
const COST_COLUMNS = ["sku", "unit_cost", "currency_code"];
const productsSchema = z.array(productSchema).min(1).max(1000);
const importSchema = z.union([
  z.strictObject({ products: productsSchema, supplier_id: idText.optional() }),
  z.strictObject({ csv: z.string().min(1).max(2_000_000), supplier_id: idText.optional() }),
]);

/** @param csv A file. @returns The columns that it must have: all of them, or only the costs. */
function columnsOf(csv: string): string[] {
  return csv.split("\n", 1)[0]!.includes("supplier_sku")
    ? Object.keys(productSchema.shape)
    : COST_COLUMNS;
}

/** @param app Where the operators choose who ships, and what it costs. */
export function supplyAdminRoutes(app: App): void {
  app.get("/suppliers", async (c) => c.json(await c.var.features.supplierDesk.list()));
  app.post("/suppliers", async (c) => {
    const input = await readBody(c, supplierSchema.extend({ adapter_key: shortText }));
    return c.json({ supplier: await c.var.features.supplierDesk.create(input) }, 201);
  });
  app.get("/suppliers/rates", async (c) => {
    const { supplierDesk, config } = c.var.features;
    const regions = config.regions.map(({ name, currency, countries }) => ({
      ...{ name, currency, countries },
    }));
    return c.json({ rates: await supplierDesk.rates(), regions });
  });
  app.post("/suppliers/external", async (c) => {
    const { is_external } = await readBody(c, z.strictObject({ is_external: z.boolean() }));
    await c.var.features.supplierDesk.setExternal(is_external);
    return c.body(null, 204);
  });
  app.post("/supplier/sync", async (c) => {
    const schema = z.strictObject({
      what: z.enum(["rates", "catalog"]),
      supplier_id: idText.optional(),
    });
    const { what, supplier_id } = await readBody(c, schema);
    const { supplierSync } = c.var.features;
    if (what === "rates") return c.json(await supplierSync.rates(supplier_id));
    return c.json({ products: await supplierSync.catalog(supplier_id) });
  });
  app.post("/supplier/products", async (c) => {
    const body = await readBody(c, importSchema);
    const products =
      "csv" in body
        ? parseInput(productsSchema, readCsv(body.csv, columnsOf(body.csv)))
        : body.products;
    await c.var.features.supplierSync.saveProducts(
      products.map(({ supplier_sku, ...product }) => ({
        ...product,
        supplier_sku: supplier_sku ?? product.sku,
      })),
      body.supplier_id,
    );
    return c.json({ products: products.length });
  });
  app.get("/supplier", async (c) => {
    const { supplier_id } = readQuery(c, z.object({ supplier_id: idText.optional() }));
    return c.json({ supplier: await c.var.features.supplierDesk.read(supplier_id) });
  });
  app.post("/suppliers/:id", async (c) => {
    const input = await readBody(c, supplierSchema);
    return c.json({ supplier: await c.var.features.supplierDesk.update(idOf(c), input) });
  });
  app.post("/suppliers/:id/activate", async (c) => {
    await c.var.features.supplierDesk.activate(idOf(c));
    return c.body(null, 204);
  });
  app.post("/suppliers/:id/rates", async (c) => {
    await c.var.features.supplierDesk.saveRates(idOf(c), await readBody(c, ownRatesSchema));
    return c.body(null, 204);
  });
}

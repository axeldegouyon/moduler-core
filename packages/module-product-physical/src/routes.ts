import {
  type App,
  type CoreServices,
  type FeatureRoutes,
  idOf,
  idText,
  pageQuery,
  parseInput,
  readBody,
  readCsv,
  readQuery,
  type Request,
  sendPdf,
  shortText,
  unauthorized,
} from "@moduler/sdk/feature";
import { countryCodeSchema, currencyCodeSchema, FULFILMENT_STAGES, z } from "@moduler/sdk";
import type { Tracking } from "@moduler/sdk/service";
import type { PhysicalDesk } from "./orders/desk.ts";
import { drawPackingSlip } from "./orders/packing-slip.ts";
import { type OrderProgress, ownPartOf } from "./orders/progress.ts";
import type { Returns } from "./orders/returns.ts";
import { ownRatesSchema } from "./shipping/own-rates.ts";
import type { Stock } from "./stock/stock.ts";
import type { SupplierDesk } from "./supply/desk.ts";
import { OWN } from "./supply/gateways.ts";
import type { Suppliers } from "./supply/suppliers.ts";
import type { SupplierSync } from "./supply/sync.ts";

/** What the routes work with. */
export interface Services extends Pick<CoreServices, "config" | "orders" | "products"> {
  desk: PhysicalDesk;
  progress: OrderProgress;
  returns: Returns;
  stock: Stock;
  suppliers: Suppliers;
  supplierDesk: SupplierDesk;
  supplierSync: SupplierSync;
}
type Own = (c: Request) => Services;

const parcelSchema = z.strictObject({
  carrier: shortText,
  tracking_number: shortText,
  tracking_url: z.url({ protocol: /^https$/ }).optional(),
});
const lineSchema = z.strictObject({ id: idText, quantity: z.number().int().min(0).max(10_000) });
/** An order is cancelled in the core: its money goes back too. */
const stages = FULFILMENT_STAGES.filter((stage) => stage !== "CANCELLED");

const stockSchema = z.strictObject({
  levels: z
    .array(
      z.strictObject({
        variant_id: idText,
        /** Null when it is never out of stock. */
        on_hand: z.number().int().min(0).max(100_000_000).nullable(),
      }),
    )
    .min(1)
    .max(1000),
});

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

/** @param parcel A parcel that an operator writes. @returns It, as the suppliers describe theirs. */
function toTracking(parcel: z.output<typeof parcelSchema>): Tracking {
  return {
    carrier: parcel.carrier,
    trackingNumber: parcel.tracking_number,
    ...(parcel.tracking_url && { trackingUrl: parcel.tracking_url }),
  };
}

/** @param app Where the operators ship the orders. @param own The services of the module. */
function orderRoutes(app: App, own: Own): void {
  app.get("/orders/:id", async (c) => {
    const { desk, returns } = own(c);
    const [{ orders }, back] = await Promise.all([
      desk.list({ orderId: idOf(c), isQueue: false, limit: 1, offset: 0 }),
      returns.ofOrder(idOf(c)),
    ]);
    return c.json({ order: orders[0] ?? null, returns: back });
  });
  app.get("/orders/:id/packing-slip", async (c) => {
    const { orders, config } = own(c);
    const order = ownPartOf(await orders.read(idOf(c)));
    const { name: storeName, timeZone } = config.identity;
    const slip = await drawPackingSlip({ order, storeName, timeZone });
    return sendPdf(c, `packing-slip-${order.number}.pdf`, slip);
  });
  app.post("/orders/:id/stage", async (c) => {
    const schema = z.strictObject({ stage: z.enum(stages), parcel: parcelSchema.optional() });
    const { stage, parcel } = await readBody(c, schema);
    await own(c).progress.move(idOf(c), stage, parcel && toTracking(parcel), c.var.operator.id);
    return c.body(null, 204);
  });
  app.post("/orders/:id/parcels/:parcel_id", async (c) => {
    const parcel = toTracking(await readBody(c, parcelSchema));
    await own(c).progress.correctParcel(idOf(c), idOf(c, "parcel_id"), parcel);
    return c.body(null, 204);
  });
  app.post("/orders/:id/returns", async (c) => {
    const { items } = await readBody(c, z.strictObject({ items: z.array(lineSchema).max(100) }));
    const id = await own(c).returns.request(idOf(c), items, { by: c.var.operator.id });
    return c.json({ id }, 201);
  });
  app.post("/orders/:id/returns/:return_id/receive", async (c) => {
    const schema = z.strictObject({
      items: z.array(lineSchema).max(100).optional(),
      is_sellable: z.boolean().default(true),
    });
    const { items = null, is_sellable } = await readBody(c, schema);
    const about = { by: c.var.operator.id, isSellable: is_sellable };
    await own(c).returns.receive(idOf(c), idOf(c, "return_id"), items, about);
    return c.body(null, 204);
  });
  app.delete("/orders/:id/returns/:return_id", async (c) => {
    await own(c).returns.cancel(idOf(c), idOf(c, "return_id"));
    return c.body(null, 204);
  });
  app.get("/to-ship", async (c) => {
    // Only those that wait for an operator, or all of them.
    const schema = pageQuery.extend({ queue: z.stringbool().default(false) });
    const { queue: isQueue, limit, offset } = readQuery(c, schema);
    const { desk, suppliers } = own(c);
    const [found, supplier] = await Promise.all([
      desk.list({ isQueue, limit, offset }),
      suppliers.active(),
    ]);
    return c.json({ ...found, is_external: supplier.adapter_key !== OWN });
  });
  app.post("/to-ship/:id/placed", async (c) => {
    const { supplier_ref } = await readBody(c, z.strictObject({ supplier_ref: shortText }));
    await own(c).progress.placedByHand(idOf(c), supplier_ref, c.var.operator.id);
    return c.body(null, 204);
  });
}

/** @param app Where the operators count what they have. @param own The services of the module. */
function stockRoutes(app: App, own: Own): void {
  app.get("/stock", async (c) => {
    const { stock, products } = own(c);
    const { levels, count } = await stock.list(readQuery(c, pageQuery));
    return c.json({ levels: await products.titled(levels), count });
  });
  app.post("/stock", async (c) => {
    const { levels } = await readBody(c, stockSchema);
    const { stock } = own(c);
    const location_id = await stock.mainPlace();
    await stock.set(levels.map((level) => ({ ...level, location_id })));
    return c.body(null, 204);
  });
}

/** @param app Where the operators choose who ships, and what it costs. @param own The services of the module. */
function supplyRoutes(app: App, own: Own): void {
  app.get("/suppliers", async (c) => c.json(await own(c).supplierDesk.list()));
  app.post("/suppliers", async (c) => {
    const input = await readBody(c, supplierSchema.extend({ adapter_key: shortText }));
    return c.json({ supplier: await own(c).supplierDesk.create(input) }, 201);
  });
  app.get("/suppliers/rates", async (c) => {
    const { supplierDesk, config } = own(c);
    const regions = config.regions.map(({ name, currency, countries }) => ({
      ...{ name, currency, countries },
    }));
    return c.json({ rates: await supplierDesk.rates(), regions });
  });
  app.post("/suppliers/external", async (c) => {
    const { is_external } = await readBody(c, z.strictObject({ is_external: z.boolean() }));
    await own(c).supplierDesk.setExternal(is_external);
    return c.body(null, 204);
  });
  app.post("/suppliers/:id", async (c) => {
    const input = await readBody(c, supplierSchema);
    return c.json({ supplier: await own(c).supplierDesk.update(idOf(c), input) });
  });
  app.post("/suppliers/:id/activate", async (c) => {
    await own(c).supplierDesk.activate(idOf(c));
    return c.body(null, 204);
  });
  app.post("/suppliers/:id/rates", async (c) => {
    await own(c).supplierDesk.saveRates(idOf(c), await readBody(c, ownRatesSchema));
    return c.body(null, 204);
  });
  app.get("/supplier", async (c) => {
    const { supplier_id } = readQuery(c, z.object({ supplier_id: idText.optional() }));
    return c.json({ supplier: await own(c).supplierDesk.read(supplier_id) });
  });
  app.post("/supplier/sync", async (c) => {
    const schema = z.strictObject({
      what: z.enum(["rates", "catalog"]),
      supplier_id: idText.optional(),
    });
    const { what, supplier_id } = await readBody(c, schema);
    const { supplierSync } = own(c);
    if (what === "rates") return c.json(await supplierSync.rates(supplier_id));
    return c.json({ products: await supplierSync.catalog(supplier_id) });
  });
  app.post("/supplier/products", async (c) => {
    const body = await readBody(c, importSchema);
    const products =
      "csv" in body
        ? parseInput(productsSchema, readCsv(body.csv, columnsOf(body.csv)))
        : body.products;
    await own(c).supplierSync.saveProducts(
      products.map(({ supplier_sku, ...product }) => ({
        ...product,
        supplier_sku: supplier_sku ?? product.sku,
      })),
      body.supplier_id,
    );
    return c.json({ products: products.length });
  });
}

/** Where the operators ship, and where the suppliers say what they did. */
export const routes: FeatureRoutes<Services> = {
  admin(app, own) {
    orderRoutes(app, own);
    stockRoutes(app, own);
    supplyRoutes(app, own);
  },
  hooks(app, own) {
    app.post("/", async (c) => {
      if (await own(c).progress.receive(await c.req.text(), c.req.header())) {
        return c.body(null, 200);
      }
      throw unauthorized("Unknown sender");
    });
  },
};

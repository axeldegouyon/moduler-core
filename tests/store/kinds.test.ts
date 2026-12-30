import { defineFeature } from "@moduler/core/module";
import { defineModule, type InstalledModule, z } from "@moduler/contracts";
import { afterEach, beforeEach, expect, it } from "vitest";
import { CATALOG, expectOk, type Operator, TestStore } from "../support/index.js";

/** Files that a customer downloads as soon as they paid: a kind of product that is not shipped. */
const about = defineModule({
  ...{ family: "product", name: "downloads", title: "Downloads", settings: z.strictObject({}) },
  productKind: { isDelivered: false, needsSafety: false, withdrawal: "order" },
});
/** The orders that it was told of. */
let told: string[];
const downloads = {
  definition: about,
  create: defineFeature(about, {
    build: ({ fulfilments }) => ({
      services: {},
      products: {
        available: async (db, { ids }) => {
          const rows = await db
            .selectFrom("variant")
            .innerJoin("product", "product.id", "variant.product_id")
            .select("variant.id")
            .where("product.kind", "=", about.name)
            .where("variant.id", "in", [...ids])
            .execute();
          return new Map(rows.map(({ id }) => [id, Infinity]));
        },
        place: async (_db, { order }) => {
          told.push(`place ${order.lines.map(({ title }) => title).join()}`);
        },
        fulfil: async (db, { order }) => {
          told.push(`fulfil ${order.lines.map(({ title }) => title).join()}`);
          const step = { kind: about.name, stage: "DELIVERED", source: "store" } as const;
          await fulfilments.reach(db, order, step);
        },
        cancel: async () => async () => undefined,
      },
    }),
  }),
} as unknown as InstalledModule;

/** A book to read, without a weight, a stock or a safety information. */
const BOOK = {
  ...{ handle: "sample-book", title: "Sample book", kind: "downloads" },
  variants: [{ sku: "BOOK", title: "Book", prices: { eur: 9 } }],
};

let store: TestStore;
let owner: Operator;
beforeEach(async () => {
  told = [];
  store = await TestStore.open({
    modules: [downloads],
    answers: { modules: [{ family: "product", name: "downloads" }] },
    catalog: { ...CATALOG, products: [...CATALOG.products, BOOK] } as typeof CATALOG,
  });
  owner = await store.operator();
});
afterEach(() => store?.close());

it("sells what is not shipped, without a delivery to choose", async () => {
  const { product_kinds } = expectOk(await owner.get("/admin/store")).data;
  expect(product_kinds).toEqual([
    { name: "physical", title: "Physical products" },
    { name: "downloads", title: "Downloads" },
  ]);
  const cart = await store.shopper.cart([{ sku: "BOOK", quantity: 1 }]);
  expect(cart).toMatchObject({ item_total: 9, free_shipping_missing: null });
  const { data } = expectOk(await store.shopper.pay(cart.id, "sandbox"));
  expect(data).toMatchObject({ status: "PLACED", order: { total: 9 } });
  await store.work();
  expect(told).toEqual(["place Sample book", "fulfil Sample book"]);
  expect(await store.stageOf(data.order.id)).toBe("DELIVERED");
  expect(await store.sent("order_delivered")).toHaveLength(1);
  // The customer has it: only a withdrawal gives it back.
  expect((await owner.post(`/admin/orders/${data.order.id}/cancel`)).status).toBe(400);
});

it("gives each module its part of an order, and moves them apart", async () => {
  const { shopper } = store;
  const items = ["MUG", "BOOK"].map((sku) => ({ sku, quantity: 1 }));
  const cart = await shopper.cart(items);
  // Only the mug counts for the delivery, but the order is the one of the customer: whole.
  const refused = await shopper.post(`/store/carts/${cart.id}/payment`, { provider: "sandbox" });
  expect(refused.status).toBe(400);
  expectOk(await shopper.ship(cart.id));
  const { order } = expectOk(await shopper.pay(cart.id, "sandbox")).data;
  await store.work();
  expect(told).toEqual(["place Sample book", "fulfil Sample book"]);
  const { fulfilments, lines } = expectOk(await owner.get(`/admin/orders/${order.id}`)).data.order;
  expect(lines.map(({ kind }: { kind: string }) => kind)).toEqual(["physical", "downloads"]);
  const stages = fulfilments.map((part: { kind: string; stage: string }) => [
    part.kind,
    part.stage,
  ]);
  expect(new Map(stages)).toEqual(
    new Map([
      ["physical", "RECEIVED"],
      ["downloads", "DELIVERED"],
    ]),
  );
  expect(
    await store.tables("product-physical").selectFrom("stock_reservation").selectAll().execute(),
  ).toHaveLength(1);
});

it("keeps a product to its kind, and sells none once its module is off", async () => {
  const { id } = (await store.shopper.get("/store/products/by-handle/sample-book")).data;
  const moved = await owner.post(`/admin/products/${id}`, { kind: "physical" });
  expect([moved.status, moved.data.message]).toEqual([
    400,
    "A product keeps its kind: create another one",
  ]);
  await store.turn("product", "downloads", false);
  const { data } = await store.shopper.get("/store/products/by-handle/sample-book");
  expect(data.variants[0].inStock).toBe(false);
  // A store needs something to sell.
  const last = await owner.post("/admin/modules/product/physical", { is_active: false });
  expect(last.status).toBe(400);
  expect(expectOk(await owner.get("/admin/store")).data.product_kinds).toHaveLength(1);
});

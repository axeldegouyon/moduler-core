import { afterAll, beforeAll, expect, it } from "vitest";
import { expectOk, TestStore } from "../support/index.js";

let store: TestStore;
beforeAll(async () => {
  store = await TestStore.open();
});
afterAll(() => store?.close());

it("applies VAT per country, tiers, and shipping from the supplier's rates", async () => {
  const { shopper } = store;
  const cart = await shopper.cart([{ sku: "MUG", quantity: 3 }]);
  const { cart: shipped } = expectOk(await shopper.ship(cart.id)).data;
  expect(shipped).toMatchObject({ item_total: 48, shipping_total: 6.9, total: 54.9 });
  expect(shipped.tax_total).toBeCloseTo(54.9 - 54.9 / 1.2, 2);
  const belgian = await shopper.cart([{ sku: "MUG", quantity: 1 }], { country: "be" });
  expect(belgian.tax_total).toBeCloseTo(20 - 20 / 1.21, 2);
  const large = await shopper.cart([{ sku: "BOWL", quantity: 4 }]);
  expect((await shopper.ship(large.id)).data.cart.shipping_total).toBe(0);
});

it("turns a paid cart into one order, one event and one supplier order", async () => {
  const { shopper } = store;
  const cart = await shopper.cart([{ sku: "SET", quantity: 1 }]);
  await shopper.ship(cart.id);
  const paid = await shopper.pay(cart.id);
  expect(paid.data).toMatchObject({ status: "PLACED", order: { total: 51.9 } });
  const again = await shopper.post(`/store/carts/${cart.id}/complete`);
  expect(again.data.order.id).toBe(paid.data.order.id);
  const { data } = await shopper.get(`/store/carts/${cart.id}/order`);
  // The link is signed at each reading, until a later second.
  const status_url = expect.stringContaining("/order-status#token=");
  expect(data.order).toEqual({ ...paid.data.order, status_url });

  expect(await store.work()).toBe(0);
  const atSupplier = await store
    .tables("product-physical")
    .selectFrom("supplier_order")
    .innerJoin("supplier_order_line as line", "line.supplier_order_id", "supplier_order.id")
    .select(["handoff_status", "supplier_ref", "line.supplier_sku", "line.quantity"])
    .where("order_id", "=", data.order.id)
    .orderBy("line.supplier_sku")
    .execute();
  expect(atSupplier).toMatchObject([
    { handoff_status: "SUBMITTED", supplier_sku: "S-BOWL", quantity: 1 },
    { handoff_status: "SUBMITTED", supplier_sku: "S-MUG", quantity: 2 },
  ]);
  expect(await store.events("order.placed")).toMatchObject([{ id: data.order.event_id }]);
});

it("shows the catalog in the customer's language, and keeps it on the cart", async () => {
  const titleOf = async (locale: string) => {
    const path = `/store/products/by-handle/sample-mug?locale=${locale}`;
    const product = (await store.shopper.get(path)).data;
    return [product.title, product.variants[0].title, product.attributes.materials];
  };
  expect(await titleOf("en")).toEqual(["Sample mug", "Mug", ["stoneware"]]);
  expect(await titleOf("fr")).toEqual(["Tasse d'exemple", "Tasse", ["grès"]]);
  const { categories } = (await store.shopper.get("/store/categories?locale=fr")).data;
  const names = categories.map(({ name }: { name: string }) => name);
  expect(names).toEqual(expect.arrayContaining(["Tableware", "Tasses"]));
  const cart = await store.shopper.cart([{ sku: "MUG", quantity: 1 }], { locale: "fr" });
  expect(cart.items[0].title).toBe("Tasse d'exemple");
});

it("hides a product that is not published", async () => {
  const product = (await store.shopper.get("/store/products/by-handle/sample-bowl")).data;
  const url = `/store/products/${product.id}`;
  expect((await store.shopper.get(url)).status).toBe(200);
  await store.features.products.save(product.id, { status: "DRAFT" }, "test");
  expect((await store.shopper.get(url)).status).toBe(404);
  const cart = await store.shopper.cart([]);
  const item = { variant_id: product.variants[0].id, quantity: 1 };
  expect((await store.shopper.post(`/store/carts/${cart.id}/items`, item)).status).toBe(404);
  await store.features.products.save(product.id, { status: "PUBLISHED" }, "test");
});

it("shows the tiers and the content of a bundle, and the ways to ship a cart", async () => {
  const read = async (handle: string) =>
    (await store.shopper.get(`/store/products/by-handle/${handle}`)).data.variants[0];
  expect(await read("sample-mug")).toMatchObject({
    tiers: [
      { from: 2, amount: 18 },
      { from: 3, amount: 16 },
    ],
    components: [],
  });
  const { components } = await read("sample-set");
  expect(components.map(({ title, quantity }: any) => [title, quantity]).sort()).toEqual([
    ["Sample bowl", 1],
    ["Sample mug", 2],
  ]);
  const cart = await store.shopper.cart([{ sku: "MUG", quantity: 3 }]);
  const { options } = (await store.shopper.get(`/store/carts/${cart.id}/shipping`)).data;
  expect(options[0]).toMatchObject({ price: 6.9, currency_code: "eur" });
  expect(options[0].from <= options[0].to).toBe(true);
});

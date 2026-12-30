import { afterAll, beforeAll, expect, it } from "vitest";
import { ADDRESS, expectOk, TestStore } from "../support/index.js";

let store: TestStore;
beforeAll(async () => {
  store = await TestStore.open();
});
afterAll(() => store?.close());

/** @param sku A variant. @returns Its product. */
const productOf = async (sku: string) => {
  const { product_id } = await store.db
    .selectFrom("variant")
    .select("product_id")
    .where("sku", "=", sku)
    .executeTakeFirstOrThrow();
  return product_id;
};

it("places a cart that a code made free after its payment was opened", async () => {
  const { shopper, bank } = store;
  const { promotions } = store.own("promotions");
  const free = (name: string, applies_to: "ITEMS" | "SHIPPING", is_automatic: boolean) =>
    promotions.save(null, {
      ...{ name, applies_to, is_automatic, status: "ACTIVE", kind: "PERCENT", value: 100 },
      ...{ currency_code: null, minimum_amount: null, minimum_currency: null },
      ...{ starts_at: null, ends_at: null, usage_limit: null, product_ids: [], category_ids: [] },
    });
  const delivery = await free("Free delivery", "SHIPPING", true);
  await promotions.addCode(await free("Gift", "ITEMS", false), { code: "GIFT" });
  const cart = await shopper.cart([{ sku: "MUG", quantity: 1 }]);
  await shopper.ship(cart.id);
  bank.answer = "confirm";
  const opened = await shopper.post(`/store/carts/${cart.id}/payment`, { provider: "sandbox" });
  expect(opened.data).toMatchObject({ next: { kind: "form" } });
  expectOk(await shopper.post(`/store/carts/${cart.id}/code`, { code: "GIFT" }));
  const refused = await shopper.post(`/store/carts/${cart.id}/payment`, { provider: "sandbox" });
  expect(refused.status).toBe(400);
  const { data } = expectOk(await shopper.post(`/store/carts/${cart.id}/complete`));
  expect(data).toMatchObject({ status: "PLACED", order: { total: 0 } });
  expect(await store.work()).toBe(0);
  expect([...bank.movements.keys()]).toEqual([]);
  await promotions.remove(delivery);
  bank.answer = "accept";
});

it("leaves out what is not sold any more, and sells the rest", async () => {
  const { shopper, features } = store;
  const both = [
    { sku: "MUG", quantity: 1 },
    { sku: "BOWL", quantity: 1 },
  ];
  const cart = await shopper.cart(both);
  const alone = await shopper.cart([both[1]!]);
  const bowl = await productOf("BOWL");
  await features.products.save(bowl, { status: "DRAFT" }, "test");
  const read = async (id: string) => (await shopper.get(`/store/carts/${id}`)).data.cart;
  expect((await read(cart.id)).items).toMatchObject([{ title: "Sample mug" }]);
  expect(await read(alone.id)).toMatchObject({ items: [], total: 0 });
  expect((await shopper.post(`/store/carts/${alone.id}/complete`)).status).toBe(400);
  await shopper.ship(cart.id);
  const { data } = await shopper.pay(cart.id);
  expect(data).toMatchObject({ status: "PLACED", order: { total: 24.9 } });
  await features.products.save(bowl, { status: "PUBLISHED" }, "test");
});

it("subscribes nobody who has no account", async () => {
  const { shopper } = store;
  const { id } = await shopper.cart([]);
  const choices = { subscriptions: { interval_days: 30 } };
  const item = { variant_id: await shopper.variantId("MUG"), quantity: 1, choices };
  expect((await shopper.post(`/store/carts/${id}/items`, item)).status).toBe(401);
  const mandate_text = "I agree to be charged every 30 days";
  const agreed = await shopper.post("/store/subscriptions/agreement", {
    cart_id: id,
    mandate_text,
  });
  expect(agreed.status).toBe(401);
});

it("follows the language of the page, and the country with it", async () => {
  const { shopper } = store;
  const cart = await shopper.cart([{ sku: "MUG", quantity: 1 }]);
  expect(cart).toMatchObject({ locale: "en", countries: ["fr"] });
  const { data } = expectOk(await shopper.post(`/store/carts/${cart.id}/locale?locale=en-BE`));
  expect(data.cart).toMatchObject({ locale: "en-BE", countries: ["be"] });
  expect(data.cart.items).toMatchObject([{ quantity: 1 }]);
});

it("tells the price and the days of a delivery before there is a cart", async () => {
  const { shopper } = store;
  const variant = await shopper.variantId("MUG");
  const ask = (about: string) =>
    shopper.get(`/store/delivery-estimate?locale=en&variant_id=${variant}&quantity=1${about}`);
  const { methods } = expectOk(await ask("&country=fr")).data;
  expect(methods).toContainEqual(
    expect.objectContaining({ code: "STANDARD", price: 4.9, currency_code: "eur" }),
  );
  expect(methods.every(({ from, to }: { from: string; to: string }) => from <= to)).toBe(true);
  expect((await ask("&country=us")).status).toBe(404);
  expect((await ask("")).status).toBe(400);
});

it("counts the stock of the variants that exist only", async () => {
  const owner = await store.operator();
  const count = (variant_id: string) =>
    owner.post("/admin/product-physical/stock", { levels: [{ variant_id, on_hand: 5 }] });
  expect((await count("var_unknown")).status).toBe(409);
  expect((await count(await store.variantId("MUG"))).status).toBe(204);
});

it("refuses the character that the database cannot keep", async () => {
  const { shopper } = store;
  expect((await shopper.get("/store/products?q=mug%00")).status).toBe(400);
  const cart = await shopper.cart([]);
  const send = (first_name: string) =>
    shopper.post(`/store/carts/${cart.id}/details`, {
      shipping_address: { ...ADDRESS, country_code: "fr", first_name },
    });
  expect((await send("Sam\u0000")).status).toBe(400);
  // The same characters, typed one after the other, are an ordinary text.
  expect((await send("Sam\\u0000")).status).toBe(200);
});

import { defineModule, type InstalledModule, z } from "@moduler/contracts";
import { SandboxSupplierAdapter } from "../support/supplier/server.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { expectOk, type Operator, reviewToken, TestStore } from "../support/index.js";

/** A supplier with a key, to change the supplier of a store. */
const second = new SandboxSupplierAdapter({ callbackSecret: "second-callback-secret" });
const secondModule = {
  definition: defineModule({
    ...{ family: "supplier", name: "second", title: "Second", settings: z.strictObject({}) },
    secrets: ["apiKey"],
  }),
  create: () => second,
} as unknown as InstalledModule;

let store: TestStore;
let owner: Operator;
beforeEach(async () => {
  store = await TestStore.open({ modules: [secondModule] });
  owner = await store.operator();
});
afterEach(() => store?.close());

const get = async (path: string) => expectOk(await owner.get(`/admin/${path}`)).data;
const post = (path: string, body: object = {}) => owner.post(`/admin/${path}`, body);
const change = (values: object) => post("settings", { values });
const visible = async () => (await store.shopper.get("/store/config")).data;

it("shows a change in the admin and in the store, and gives the default back", async () => {
  const setting = async (key: string) =>
    (await get("settings")).settings.find((entry: { key: string }) => entry.key === key);
  expect(await setting("returns.windowDays")).toMatchObject({
    ...{ value: 14, default: 14, type: "number", locked: null },
  });
  const values = { "returns.windowDays": 30, "identity.name": "Renamed Store" };
  expect((await change(values)).status).toBe(204);
  expect(await visible()).toMatchObject({
    returns: { windowDays: 30 },
    identity: { name: "Renamed Store" },
  });
  expect(JSON.stringify(await visible())).not.toMatch(/adminPassword|markup|COMEBACK/);
  await change({ "returns.windowDays": null });
  expect((await visible()).returns.windowDays).toBe(14);
});

it("refuses a wrong value, and saves nothing", async () => {
  const { name } = (await visible()).identity;
  const refused = await change({ "identity.name": "Not saved", "returns.windowDays": 3 });
  expect(refused.status).toBe(400);
  expect(refused.data.message).toContain("returns.windowDays");
  expect((await visible()).identity.name).toBe(name);
  expect((await change({})).status).toBe(400);
  expect((await change({ "security.unknown": 1 })).status).toBe(400);
});

it("prices the next cart with the new shipping settings", async () => {
  const cart = await store.shopper.cart([{ sku: "MUG", quantity: 1 }]);
  const priceOf = async () =>
    (await store.shopper.get(`/store/carts/${cart.id}/shipping`)).data.options[0].price;
  const before = await priceOf();
  await store.adjust("product-physical", { price: { type: "flat", amount: before + 2 } });
  expect(await priceOf()).toBe(before + 2);
  await store.shopper.ship(cart.id);
  const { order } = (await store.shopper.pay(cart.id)).data;
  expect(order.total).toBe(20 + before + 2);
});

it("shows and accepts no review once they are turned off", async () => {
  const order = await store.shopper.buy([{ sku: "MUG", quantity: 1 }]);
  const token = reviewToken(store, order.id);
  const lookup = async () => (await store.shopper.post("/store/reviews/lookup", { token })).status;
  expect(await lookup()).toBe(200);
  await store.turn("feature", "reviews", false);
  expect(await lookup()).toBe(404);
  const review = { line_id: "line_1", rating: 5, body: "Good", display_name: "Ana" };
  const body = { token, reviews: [{ ...review, publish_consent: true }] };
  expect((await store.shopper.post("/store/reviews", body)).status).toBe(404);
});

it("credits no affiliate once they are turned off, and keeps what is due", async () => {
  const creator = { handle: "creator", display_name: "Creator", contact_email: "c@example.com" };
  const { id } = (await post("affiliates", creator)).data;
  const buy = async () => {
    const cart = await store.shopper.cart([{ sku: "MUG", quantity: 1 }]);
    await store.features.carts.choose(cart.id, "affiliates", { id });
    await store.shopper.ship(cart.id);
    expectOk(await store.shopper.pay(cart.id));
    return (await store.tables("affiliates").selectFrom("commission_entry").selectAll().execute())
      .length;
  };
  expect(await buy()).toBe(1);
  await store.turn("feature", "affiliates", false);
  expect(await buy()).toBe(1);
  expect((await store.shopper.get("/store/affiliates/welcome/creator")).status).toBe(404);
});

it("changes the supplier once the new one can deliver, and keeps the sent orders", async () => {
  const sent = async (orderId: string) =>
    store
      .tables("product-physical")
      .selectFrom("supplier_order")
      .selectAll()
      .where("order_id", "=", orderId)
      .executeTakeFirstOrThrow();
  const buy = async () => {
    const order = await store.shopper.buy([{ sku: "MUG", quantity: 1 }], { provider: "sandbox" });
    await store.work();
    return sent(order.id);
  };
  const old = await buy();
  const account = { name: "Second", ship_from_country: "de" };
  expectOk(await post("modules/supplier/second", { is_active: true }));
  const created = expectOk(
    await post("product-physical/suppliers", { ...account, adapter_key: "second" }),
  );
  const { supplier } = created.data;
  expect(supplier.is_active).toBe(false);
  const activate = () => post(`product-physical/suppliers/${supplier.id}/activate`);
  const noKey = await activate();
  expect([noKey.status, noKey.data.message]).toEqual([400, expect.stringContaining("apiKey")]);
  const secrets = { apiKey: "never-shown" };
  const keyed = await post(`product-physical/suppliers/${supplier.id}`, { ...account, secrets });
  expect(keyed.data.supplier).toMatchObject({ known_secrets: ["apiKey"], missing_secrets: [] });
  for (const path of ["product-physical/suppliers", "product-physical/supplier"]) {
    expect(JSON.stringify(await get(path))).not.toMatch(/never-shown|"secrets":"/);
  }
  expect((await post("modules/supplier/sandbox", { is_active: false })).status).toBe(400);
  expect((await activate()).data.message).toContain("S-MUG");
  const mapped = await post("product-physical/supplier/products", {
    supplier_id: supplier.id,
    csv: "sku,supplier_sku,unit_cost,currency_code,stock\nMUG,2-MUG,5,eur,7\nBOWL,2-BOWL,7,eur,8",
  });
  expect(mapped.data).toEqual({ products: 2 });
  expect((await activate()).status).toBe(204);

  const next = await buy();
  expect(next.handoff_status).toBe("SUBMITTED");
  expect(second.orderCount).toBe(1);
  expect((await get("product-physical/supplier")).supplier.name).toBe("Second");

  for (const [service, order] of [
    [store.supplier, old],
    [second, next],
  ] as const) {
    service.setStatus(order.supplier_ref!, "packing");
    const { rawBody, headers } = service.signCallback(order.supplier_ref!, "same-event-id");
    expect((await store.shopper.post("/hooks/product-physical", rawBody, headers)).status).toBe(
      200,
    );
    await store.work();
    expect(await store.stageOf(order.order_id)).toBe("PREPARING");
  }
});

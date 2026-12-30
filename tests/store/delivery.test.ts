import { afterEach, expect, it, vi } from "vitest";
import { expectOk, type Operator, TestStore, type TestStoreOptions } from "../support/index.js";

let store: TestStore;
let owner: Operator;
const open = async (options?: TestStoreOptions) => {
  store = await TestStore.open(options);
  owner = await store.operator();
};
afterEach(() => store?.close());

const get = async (path: string) => expectOk(await owner.get(`/admin/${path}`)).data;
const post = (path: string, body: object = {}) => owner.post(`/admin/${path}`, body);
const buy = async (sku: string, method?: string) => {
  const order = await store.shopper.buy([{ sku, quantity: 1 }], { method });
  await store.work();
  return order;
};
const rowOf = async (id: string) => (await get(`product-physical/orders/${id}`)).order;

it("follows a parcel only on a page of the web", async () => {
  await open();
  const order = await buy("MUG");
  const { supplier_ref: ref } = await rowOf(order.id);
  const read = store.supplier.getOrderSnapshot.bind(store.supplier);
  const urls = ["javascript:alert(1)", "https://post.example.com/T-1"];
  vi.spyOn(store.supplier, "getOrderSnapshot").mockImplementation(async (asked) => ({
    ...(await read(asked)),
    trackings: urls.map((trackingUrl, index) => ({
      ...{ carrier: "Post", trackingNumber: `T-${index}`, trackingUrl },
    })),
  }));
  store.supplier.setStatus(ref, "in_transit");
  await store.own("product-physical").progress.followAll();
  await store.work();
  const { shipments } = await rowOf(order.id);
  expect(shipments.map((one: { tracking_url: string }) => one.tracking_url).sort()).toEqual([
    urls[1],
    null,
  ]);
});

it("ships its own orders once the external supplier is off", async () => {
  await open();
  const before = await buy("MUG");
  expect((await post("product-physical/suppliers/external", { is_external: false })).status).toBe(
    204,
  );
  const { rates } = await get("product-physical/suppliers/rates");
  expect(rates.methods).toHaveLength(1);
  const bike = {
    ...{ ...rates.methods[0], name: "By bike" },
    prices: [{ countries: ["fr"], upToG: 9000, amount: 6.5 }],
  };
  const path = `product-physical/suppliers/${rates.supplier_id}/rates`;
  expect((await post(path, { methods: [bike, bike] })).status).toBe(400);
  expect((await post(path, { methods: [bike] })).status).toBe(204);

  const order = await buy("SET", "standard");
  const row = await rowOf(order.id);
  expect(row).toMatchObject({
    ...{ handoff_status: "BY_HAND", stage: "RECEIVED", shipping_method_name: "By bike" },
    ...{ items: [{ sku: "SET", quantity: 1 }], shipping_cost: 6.5 },
    recipient: { city: "Paris" },
  });
  const queue = await get("product-physical/to-ship?queue=true");
  expect([queue.count, queue.is_external]).toEqual([1, false]);
  expect((await rowOf(before.id)).handoff_status).toBe("SUBMITTED");
  const slip = await store.core.app.request(
    `/admin/product-physical/orders/${order.id}/packing-slip`,
    {
      headers: owner.headers,
    },
  );
  expect(
    Buffer.from(await slip.arrayBuffer())
      .subarray(0, 5)
      .toString(),
  ).toBe("%PDF-");

  const sent = { carrier: "Post", tracking_number: "T-1" };
  const stage = { stage: "SHIPPED", parcel: sent };
  expect((await post(`product-physical/orders/${order.id}/stage`, stage)).status).toBe(204);
  expect((await get("product-physical/to-ship?queue=true")).count).toBe(0);
  const [shipment] = (await rowOf(order.id)).shipments;
  const right = { carrier: "Post", tracking_number: "T-2" };
  expect(
    (await post(`product-physical/orders/${before.id}/parcels/${shipment.id}`, right)).status,
  ).toBe(404);
  expect(
    (await post(`product-physical/orders/${order.id}/parcels/${shipment.id}`, right)).status,
  ).toBe(204);
  expect((await rowOf(order.id)).shipments[0].tracking_number).toBe("T-2");
  expect(JSON.stringify(await get("logs/changes?q=orders"))).toContain(order.id);

  const costs = await post("product-physical/supplier/products", {
    csv: "sku,unit_cost,currency_code\nMUG,3.2,eur",
  });
  expect(costs.data).toEqual({ products: 1 });
  expect((await post("product-physical/suppliers/external", { is_external: true })).status).toBe(
    204,
  );
  expect((await get("product-physical/suppliers")).is_external).toBe(true);
  expect((await get("product-physical/suppliers/rates")).rates).toBeNull();
});

it("keeps the checkout of the carts that were open during the switch", async () => {
  await open();
  const { shopper } = store;
  const items = [{ sku: "MUG", quantity: 1 }];
  const changed = await shopper.cart(items);
  const paying = await shopper.cart(items, { email: "other@example.com" });
  const offers = async () =>
    (await shopper.get(`/store/carts/${changed.id}/shipping`)).data.options as { id: string }[];
  await shopper.ship(changed.id);
  await shopper.ship(paying.id);
  const before = await offers();
  expectOk(await post("product-physical/suppliers/external", { is_external: false }));
  const after = await offers();
  expect(after).toHaveLength(1);
  expect(before.map(({ id }) => id)).not.toContain(after[0]!.id);
  const [line] = changed.items;
  const path = `/store/carts/${changed.id}/items/${line.id}`;
  const { data } = expectOk(await shopper.post(path, { quantity: 2 }));
  // The method that is gone leaves the cart: the customer chooses again.
  expect(data.cart.shipping_option_id).toBeNull();
  const refused = await shopper.post(`/store/carts/${paying.id}/payment`, { provider: "system" });
  expect(refused.status).toBe(400);
  expectOk(await shopper.ship(paying.id, "standard"));
  expect((await shopper.pay(paying.id)).data.status).toBe("PLACED");
});

it("follows the countries of the store in its own prices", async () => {
  await open();
  await post("product-physical/suppliers/external", { is_external: false });
  const { setup } = await get("setup");
  const [france, belgium] = setup.regions;
  const regions = [{ ...france, countries: ["fr", "lu"], vatRates: { fr: 20, lu: 17 } }, belgium];
  expect((await post("setup", { ...setup, id: undefined, regions })).status).toBe(204);
  const options = await store.features.kinds.deliveries(store.db, {
    ...{ countryCode: "lu", currencyCode: "eur", total: 20, now: new Date() },
    lines: [{ kind: "physical", variant_id: await store.variantId("MUG"), quantity: 1 }],
  });
  expect(options).toHaveLength(1);
});

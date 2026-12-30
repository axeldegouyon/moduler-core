import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it } from "vitest";
import { countsRequests, SETTINGS, TestStore } from "../support/index.js";

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open({
    answers: { settings: { ...SETTINGS, "security.requestsPerMinute": 30 } },
    env: countsRequests(),
  });
});
afterEach(() => store?.close());

it("keeps the admin closed without a session or a second factor", async () => {
  expect((await store.shopper.get("/admin/orders")).status).toBe(401);
  const single = await store.operator("OWNER", false);
  for (const path of ["orders", "products", "settings", "../admin/orders"]) {
    expect([path, (await single.get(`/admin/${path}`)).status]).toEqual([path, 403]);
  }
  expect((await single.get("/admin/%2e%2e/admin/orders")).status).toBe(403);
  expect((await single.post("/admin/settings", {})).status).toBe(403);
  // What the profile page needs, so that a second factor can be set up.
  expect((await single.get("/admin/accounts/me")).data.has_second_factor).toBe(false);
  const double = await store.operator();
  expect((await double.get("/admin/orders")).status).toBe(200);
  // A session belongs to one kind of people.
  const customer = await store.signIn("shopper@example.com");
  expect((await customer.get("/admin/orders")).status).toBe(401);
  expect((await double.get("/store/account")).status).toBe(401);
});

it("creates the owner of a deployment once", async () => {
  const { operators } = store.features;
  const operator = { email: "first@example.com", password: "a long password" };
  const short = operators.createOwner({ ...operator, password: "short" });
  await expect(short).rejects.toThrow("12");
  expect(await operators.hasOwner()).toBe(false);
  expect(await operators.createOwner(operator)).toBe(true);
  expect(await operators.hasOwner()).toBe(true);
  expect(await operators.createOwner({ ...operator, password: "another password" })).toBe(false);
  const signIn = (password: string) =>
    store.shopper.post("/auth/sign-in/email", { email: operator.email, password });
  expect((await signIn("another password")).status).toBe(401);
  expect((await signIn(operator.password)).status).toBe(200);
});

it("throttles lookups, and never tells whether an order exists", async () => {
  const order = await store.shopper.buy([{ sku: "MUG", quantity: 1 }]);
  const lookup = (order_number: number, email: string) =>
    store.shopper.post("/store/order-status", { order_number, email });
  const wrongEmail = await lookup(order.order_number, "other@example.com");
  const wrongNumber = await lookup(9999, "shopper@example.com");
  expect(wrongEmail.status).toBe(404);
  expect(wrongEmail.data).toEqual(wrongNumber.data);
  const found = await lookup(order.order_number, "SHOPPER@example.com");
  expect(found.data.order).toMatchObject({ first_name: "Sample", city: "Paris" });
  expect(JSON.stringify(found.data)).not.toMatch(/Secret Street|75001|33612345678|shopper@/);
  const statuses = await Promise.all(
    Array.from({ length: 40 }, () => lookup(9999, "a@example.com")),
  );
  expect(statuses.filter(({ status }) => status === 429).length).toBeGreaterThan(5);
});

it("accepts only listed events and properties from a browser", async () => {
  const { id } = (await store.shopper.get("/store/products/by-handle/sample-mug")).data;
  const event = {
    ...{ event_id: randomUUID(), name: "product.viewed", subject_id: randomUUID() },
    properties: { product_id: id },
  };
  const post = (over: object) => store.shopper.post("/store/events", { ...event, ...over });
  expect((await post({})).status).toBe(202);
  expect((await post({})).status).toBe(202);
  expect((await post({ name: "order.placed" })).status).toBe(400);
  const leaking = { event_id: randomUUID(), properties: { product_id: id, note: "a@b.co" } };
  const refused = await post(leaking);
  expect(refused.status).toBe(400);
  expect(JSON.stringify(refused.data)).not.toContain("a@b.co");
  expect(await store.db.selectFrom("browsing_event").selectAll().execute()).toHaveLength(1);
  expect(await store.events("order.placed")).toEqual([]);
});

it("checks the signature of a supplier callback, then processes it once", async () => {
  const order = await store.shopper.buy([{ sku: "MUG", quantity: 1 }], { provider: "sandbox" });
  await store.work();
  const { supplier_ref } = await store
    .tables("product-physical")
    .selectFrom("supplier_order")
    .select("supplier_ref")
    .where("order_id", "=", order.id)
    .executeTakeFirstOrThrow();
  const ref = supplier_ref!;
  store.supplier.setStatus(ref, "packing");
  const { rawBody, headers } = store.supplier.signCallback(ref, "callback-1");
  const send = (body: string) => store.shopper.post("/hooks/product-physical", body, headers);
  expect((await send(rawBody.replace("callback-1", "callback-2"))).status).toBe(401);
  expect((await send(rawBody)).status).toBe(200);
  expect((await send(rawBody)).status).toBe(200);
  await store.work();
  expect(await store.stageOf(order.id)).toBe("PREPARING");
  const received = await store.db.selectFrom("inbound_webhook").selectAll().execute();
  expect(received.filter(({ source }) => source.includes("suppl"))).toHaveLength(1);
});

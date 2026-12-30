import { afterEach, beforeEach, expect, it } from "vitest";
import { expectOk, TestStore } from "../support/index.js";

const HOUR = 3_600_000;

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(() => store?.close());

/** Buys, then does what follows: the money is taken and the supplier has the order. */
const buy = async (items = [{ sku: "MUG", quantity: 2 }]) => {
  const order = await store.shopper.buy(items, { provider: "sandbox" });
  expect(await store.work()).toBe(0);
  return order;
};
const atSupplier = (orderId: string) =>
  store
    .tables("product-physical")
    .selectFrom("supplier_order")
    .selectAll()
    .where("order_id", "=", orderId)
    .executeTakeFirstOrThrow();
/** The supplier tells that an order moved. */
const reach = async (orderId: string, status: string) => {
  const { supplier_ref } = await atSupplier(orderId);
  store.supplier.setStatus(supplier_ref!, status);
  const { rawBody, headers } = store.supplier.signCallback(supplier_ref!);
  expectOk(await store.shopper.post("/hooks/product-physical", rawBody, headers));
  await store.work();
};
/** What the bank gave back. */
const refunded = () =>
  [...store.bank.movements].reduce(
    (sum, [key, amount]) => (key.startsWith("refund") ? sum - amount : sum),
    0,
  );
const openWithdrawal = async (order_number: number) => {
  const body = { order_number, email: "shopper@example.com" };
  return (await store.shopper.post("/store/withdrawals/lookup", body)).data.withdrawal;
};
const stock = async (sku: string) =>
  store
    .tables("product-physical")
    .selectFrom("stock_level")
    .select(["on_hand", "reserved"])
    .where("variant_id", "=", await store.variantId(sku))
    .executeTakeFirstOrThrow();

it("never drops a paid order that has no supplier product, and sends it once it has", async () => {
  const variantId = await store.variantId("MUG");
  const mapping = await store
    .tables("product-physical")
    .deleteFrom("supplier_product")
    .where("variant_id", "=", variantId)
    .returningAll()
    .executeTakeFirstOrThrow();
  const order = await buy();
  expect((await atSupplier(order.id)).handoff_status).toBe("UNROUTED");
  expect(await store.alerts()).toHaveLength(1);
  const { settlement } = store.features;
  const { progress } = store.own("product-physical");
  const old = { released_at: new Date(Date.now() - HOUR) };
  await store.tables("product-physical").updateTable("supplier_order").set(old).execute();
  await settlement.followAll();
  await store.work(true);
  // The operators are told once a day, not at every attempt.
  expect(await store.alerts()).toHaveLength(1);
  for (const hours of [70, 71, 100]) {
    await progress.alertWaiting(new Date(Date.now() + hours * HOUR));
  }
  expect(await store.alerts()).toHaveLength(2);
  await store.tables("product-physical").insertInto("supplier_product").values(mapping).execute();
  await progress.releaseAll();
  await store.work(true);
  expect(await atSupplier(order.id)).toMatchObject({ handoff_status: "SUBMITTED" });
});

it("takes the money, then follows the supplier until delivery", async () => {
  const order = await buy();
  expect(store.bank.movements.size).toBe(1);
  expect(await stock("MUG")).toEqual({ on_hand: 50, reserved: 2 });
  await reach(order.id, "in_transit");
  expect(await stock("MUG")).toEqual({ on_hand: 48, reserved: 0 });
  await reach(order.id, "delivered");
  expect(await store.stageOf(order.id)).toBe("DELIVERED");
  const names = (await store.events()).map(({ name }) => name);
  expect(names).toEqual(
    expect.arrayContaining(["order.placed", "order.shipped", "order.delivered"]),
  );
  for (const template of ["order_placed", "order_shipped", "order_delivered"]) {
    expect(await store.sent(template), template).toHaveLength(1);
  }
  // A message that nobody signed changes nothing.
  const { supplier_ref } = await atSupplier(order.id);
  const { rawBody } = store.supplier.signCallback(supplier_ref!);
  expect((await store.shopper.post("/hooks/product-physical", rawBody)).status).toBe(401);
});

it("asks the supplier again when it does not answer, and never orders twice", async () => {
  store.supplier.failNext(1);
  const order = await store.shopper.buy([{ sku: "MUG", quantity: 1 }], { provider: "sandbox" });
  await store.work();
  expect(await atSupplier(order.id)).toMatchObject({ handoff_status: "PENDING", attempts: 1 });
  expect(await store.work(true)).toBe(0);
  const { handoff_status, supplier_ref } = await atSupplier(order.id);
  expect(handoff_status).toBe("SUBMITTED");
  await store.own("product-physical").progress.send((await atSupplier(order.id)).id);
  expect((await atSupplier(order.id)).supplier_ref).toBe(supplier_ref);
});

it("cancels and refunds an order withdrawn before dispatch", async () => {
  const order = await buy();
  const { token, open, items } = await openWithdrawal(order.order_number);
  expect([open, items.length]).toEqual([true, 1]);
  const body = { token, name: "Sample Customer", email: "shopper@example.com" };
  expect((await store.shopper.post("/store/withdrawals", body)).status).toBe(201);
  await store.work();
  expect(await store.stageOf(order.id)).toBe("CANCELLED");
  expect(refunded()).toBe(order.total);
  expect(await stock("MUG")).toEqual({ on_hand: 50, reserved: 0 });
  // The emails and the account still show what was ordered.
  expect((await store.features.orders.read(order.id)).total).toBe(order.total);
  expect(await store.events("order.withdrawn")).toHaveLength(1);
  expect(await store.events("order.refunded")).toHaveLength(1);
  expect((await store.shopper.post("/store/withdrawals", body)).status).toBe(400);
});

it("returns a delivered order, then refunds it on receipt", async () => {
  const order = await buy();
  await reach(order.id, "delivered");
  const { token } = await openWithdrawal(order.order_number);
  const body = { token, name: "Sample Customer", email: "shopper@example.com" };
  expectOk(await store.shopper.post("/store/withdrawals", body));
  await store.work();
  expect(refunded()).toBe(0);
  const support = await store.operator("SUPPORT");
  const read = async () =>
    (await support.get(`/admin/product-physical/orders/${order.id}`)).data.returns;
  const [asked] = await read();
  expect(asked).toMatchObject({ status: "REQUESTED", lines: [{ quantity: 2 }] });
  expect(asked.instructions).toContain("sandbox carrier");
  const path = `/admin/product-physical/orders/${order.id}/returns/${asked.id}/receive`;
  expect((await support.post(path)).status).toBe(204);
  expect((await support.post(path)).status).toBe(400);
  await store.work();
  expect(refunded()).toBe(order.total);
  expect(await stock("MUG")).toEqual({ on_hand: 50, reserved: 0 });
  expect((await read())[0]).toMatchObject({ status: "RECEIVED" });
});

it("cancels at the supplier when an operator cancels, once", async () => {
  const order = await buy();
  const support = await store.operator("SUPPORT");
  const cancel = () => support.post(`/admin/orders/${order.id}/cancel`);
  const answers = await Promise.all([cancel(), cancel()]);
  expect(answers.map(({ status }) => status).sort()).toEqual([204, 204]);
  await store.work();
  expect(await store.stageOf(order.id)).toBe("CANCELLED");
  expect(refunded()).toBe(order.total);
  expect(await store.sent("order_cancelled")).toHaveLength(1);
});

it("refuses to cancel what has left, and to give back more than was paid", async () => {
  const order = await buy();
  await reach(order.id, "in_transit");
  const support = await store.operator("SUPPORT");
  const path = `/admin/orders/${order.id}`;
  expect((await support.post(`${path}/cancel`)).status).toBe(400);
  const refund = (amount: number, key: string) => support.post(`${path}/refunds`, { amount, key });
  expect((await refund(order.total + 1, "a")).status).toBe(400);
  // The same form sent twice gives back the money once.
  expect((await refund(5, "b")).status).toBe(201);
  expect((await refund(5, "b")).status).toBeLessThan(500);
  const rest = await Promise.all([refund(order.total - 5, "c"), refund(order.total - 5, "d")]);
  expect(rest.map(({ status }) => status).sort()).toEqual([201, 400]);
  await store.work();
  expect(refunded()).toBeCloseTo(order.total, 6);
});

it("sells the last piece once, whoever pays at the same moment", async () => {
  await store
    .tables("product-physical")
    .updateTable("stock_level")
    .set({ on_hand: 1 })
    .where("variant_id", "=", await store.variantId("BOWL"))
    .execute();
  const { shopper } = store;
  const carts = await Promise.all(
    ["a", "b", "c"].map((name) =>
      shopper.cart([{ sku: "BOWL", quantity: 1 }], { email: `${name}@example.com` }),
    ),
  );
  await Promise.all(carts.map(({ id }) => shopper.ship(id)));
  const answers = await Promise.all(carts.map(({ id }) => shopper.pay(id, "sandbox")));
  expect(answers.filter(({ data }) => data.status === "PLACED")).toHaveLength(1);
  await store.work();
  // Whoever paid for nothing gets their money back, or was never charged.
  const taken = [...store.bank.movements.values()].reduce((sum, amount) => sum + amount, 0);
  expect(taken).toBeCloseTo(answers.find(({ data }) => data.status === "PLACED")!.data.order.total);
});

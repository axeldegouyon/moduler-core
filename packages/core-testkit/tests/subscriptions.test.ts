import { afterEach, beforeEach, expect, it } from "vitest";
import { ADDRESS, expectOk, TestStore } from "../src/index.ts";

const EMAIL = "shopper@example.com";
const DAY = 86_400_000;

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(() => store?.close());

/** Subscribes to a mug every 30 days. */
const subscribe = async () => {
  const shopper = await store.signIn(EMAIL);
  expectOk(
    await shopper.post("/store/account/addresses", { ...ADDRESS, is_default_shipping: true }),
  );
  const cart = await shopper.cart([{ sku: "MUG", quantity: 1, interval_days: 30 }]);
  await shopper.ship(cart.id);
  const early = await shopper.post(`/store/carts/${cart.id}/payment`, { provider: "sandbox" });
  expect(early.data.message).toContain("automatic charges");
  const mandate_text = "I agree to be charged every 30 days";
  expectOk(await shopper.post(`/store/carts/${cart.id}/agreement`, { mandate_text }));
  const placed = await shopper.pay(cart.id, "sandbox", true);
  expect(placed.data).toMatchObject({ status: "PLACED", order: { total: 22.9 } });
  const read = async () => (await shopper.get("/store/subscriptions")).data.subscriptions[0];
  await store.work();
  return { shopper, subscription: await read(), read };
};
const on = (day: string, offsetDays = 0) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + offsetDays * DAY);
/** Does the renewals of a day, with the jobs that they ask for. */
const renew = async (day: Date) => {
  await store.features.renewals.run(day);
  expect(await store.work()).toBe(0);
};
const renewals = () =>
  store.db.selectFrom("subscription_renewal").selectAll().orderBy("renewal_on").execute();
/** Tells the customer of a delivery, then moves the notice as if the days had gone by. */
const announce = async (day: string) => {
  await renew(on(day, -3));
  await store.db
    .updateTable("subscription_renewal")
    .set({ notified_at: on(day, -3) })
    .where("renewal_on", "=", day)
    .execute();
};
/** What the bank took so far. */
const taken = () => [...store.bank.movements.keys()].filter((key) => key.startsWith("capture"));
/** Changes how often the mug can be delivered, as an operator does. */
const offer = async (subscription_intervals: number[]) => {
  const { product_id } = await store.db
    .selectFrom("variant")
    .select("product_id")
    .where("sku", "=", "MUG")
    .executeTakeFirstOrThrow();
  await store.features.products.save(product_id, { subscription_intervals }, "test");
  return product_id;
};

it("announces, then charges once, and creates one normal order", async () => {
  const { subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  await renew(on(day, -4));
  expect(await renewals()).toHaveLength(0);
  await announce(day);
  const [notice] = await store.sent("subscription_renewal_notice");
  expect(notice).toMatchObject({ renewal_on: day, amount: subscription.amount });
  const before = taken().length;
  const { features } = store;
  await Promise.all([features.renewals.run(on(day)), features.renewals.run(on(day))]);
  await renew(on(day));
  const [renewal] = await renewals();
  expect(renewal).toMatchObject({ status: "PAID", order_id: expect.any(String) });
  expect(taken()).toHaveLength(before + 1);
  const order = await features.orders.read(renewal!.order_id!);
  expect(order.total).toBe(subscription.amount);
  expect(await store.events("subscription.renewed")).toHaveLength(1);
  const atSupplier = await store.db
    .selectFrom("supplier_order")
    .select("handoff_status")
    .where("order_id", "=", order.id)
    .execute();
  expect(atSupplier).toEqual([{ handoff_status: "SUBMITTED" }]);
});

it("never charges a higher price before a new notice", async () => {
  const { subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  await announce(day);
  await store.db.updateTable("subscription_renewal").set({ amount: 1 }).execute();
  await renew(on(day));
  const [waiting] = await renewals();
  expect(waiting).toMatchObject({ status: "PENDING", order_id: null, amount: subscription.amount });
  expect(waiting!.notified_at!.getTime()).toBeGreaterThan(Date.now() - DAY);
});

it("tries a refused card again, then pauses without an order", async () => {
  const { read, subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  await announce(day);
  store.bank.answer = "confirm";
  await renew(on(day));
  const [email] = await store.sent("subscription_payment_failed");
  expect(email).toMatchObject({ confirmation_required: true });
  // The link of the email opens the bank's confirmation.
  const token = String(email!.manage_url).split("#token=")[1];
  const paid = await store.shopper.post("/store/subscriptions/link", { token, action: "pay" });
  expect(paid.data.status).toBe("CONFIRMATION_REQUIRED");
  store.bank.answer = "decline";
  await renew(on(day, 4));
  await renew(on(day, 8));
  const [renewal] = await renewals();
  expect(renewal).toMatchObject({ status: "FAILED", attempts: 3, order_id: null });
  expect((await read()).status).toBe("PAUSED");
  expect(await store.sent("subscription_paused")).toHaveLength(1);
});

it("lets the customer pay a refused renewal with the link of the email", async () => {
  const { read, subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  await announce(day);
  store.bank.answer = "decline";
  await renew(on(day));
  store.bank.answer = "accept";
  const [email] = await store.sent("subscription_payment_failed");
  const token = String(email!.manage_url).split("#token=")[1];
  const paid = await store.shopper.post("/store/subscriptions/link", { token, action: "pay" });
  expect(paid.data.status).toBe("PAID");
  await renew(on(day, 4));
  expect(await renewals()).toMatchObject([{ status: "PAID" }]);
  expect((await read()).next_renewal_on > day).toBe(true);
});

it("postpones a renewal that is out of stock, without a charge", async () => {
  const { subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  await announce(day);
  await store.db.updateTable("stock_level").set({ on_hand: 0 }).execute();
  const before = taken().length;
  await renew(on(day));
  expect(taken()).toHaveLength(before);
  expect(await renewals()).toMatchObject([{ status: "POSTPONED" }]);
  expect(await store.sent("subscription_postponed")).toHaveLength(1);
});

it("waits for a product that is withdrawn, then ends without a charge", async () => {
  const { read, subscription } = await subscribe();
  const id = await offer([30, 60]);
  const { products, subscriptions } = store.features;
  const count = () => subscriptions.subscribersOf(id);
  expect(await count()).toBe(1);
  await announce(subscription.next_renewal_on);
  await products.save(id, { status: "DRAFT" }, "test");
  const before = taken().length;
  await renew(on(subscription.next_renewal_on));
  expect(await renewals()).toMatchObject([{ status: "PENDING", order_id: null }]);
  expect(await store.sent("subscription_postponed")).toHaveLength(0);

  // It came back before the night.
  await products.save(id, { status: "PUBLISHED" }, "test");
  await subscriptions.endWithdrawn();
  expect(await count()).toBe(1);

  await products.save(id, { status: "DRAFT" }, "test");
  await Promise.all([subscriptions.endWithdrawn(), subscriptions.endWithdrawn()]);
  await subscriptions.endWithdrawn();
  expect(await read()).toMatchObject({ status: "CANCELLED" });
  const emails = await store.sent("subscription_unavailable");
  expect(emails).toMatchObject([{ items: [{ title: "Sample mug", quantity: 1 }] }]);
  expect(await store.events("subscription.cancelled")).toHaveLength(1);
  await renew(on(subscription.next_renewal_on, 40));
  expect(taken()).toHaveLength(before);
});

it("delivers once more, then ends, when the store removes its interval", async () => {
  const { shopper, read, subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  expect(subscription).toMatchObject({ intervals_days: [30, 60], is_last_delivery: false });
  await offer([60]);
  expect(await read()).toMatchObject({ intervals_days: [60], is_last_delivery: true });
  const url = `/store/subscriptions/${subscription.id}`;
  // The other changes do not ask for a new interval.
  expect((await shopper.post(url, { interval_days: 30, quantity: 2 })).status).toBe(200);
  await announce(day);
  expect(await store.sent("subscription_last_delivery")).toHaveLength(1);
  expect(await store.sent("subscription_renewal_notice")).toHaveLength(0);
  // The customer was told that it is the last one: a new offer does not extend it.
  await offer([30]);
  await renew(on(day));
  expect(await renewals()).toMatchObject([{ status: "PAID", order_id: expect.any(String) }]);
  expect(await read()).toMatchObject({ status: "CANCELLED", next_renewal_on: null });
  expect(await store.sent("subscription_cancelled")).toHaveLength(1);
  expect(await store.events("subscription.renewed")).toHaveLength(1);
  expect(await store.events("subscription.cancelled")).toHaveLength(1);
  const before = taken().length;
  await renew(on(day, 40));
  expect(taken()).toHaveLength(before);
});

it("delivers once more, then ends, when the store turns subscriptions off", async () => {
  const { shopper, read, subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  await store.change({ "flags.subscriptions": false });
  expect(await read()).toMatchObject({ intervals_days: [], is_last_delivery: true });
  await announce(day);
  expect(await store.sent("subscription_last_delivery")).toHaveLength(1);
  await renew(on(day));
  expect(await renewals()).toMatchObject([{ status: "PAID" }]);
  expect(await read()).toMatchObject({ status: "CANCELLED" });
  const cart = await shopper.cart([]);
  const { variant_id } = subscription;
  const item = { variant_id, quantity: 1, interval_days: 30 };
  const refused = await shopper.post(`/store/carts/${cart.id}/items`, item);
  expect(refused.status).toBe(400);
});

it("continues when its customer chooses an interval still offered", async () => {
  const { shopper, read, subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  await offer([45]);
  await announce(day);
  const url = `/store/subscriptions/${subscription.id}`;
  expect((await shopper.post(url, { interval_days: 60 })).status).toBe(400);
  const kept = await shopper.post(url, { interval_days: 45 });
  expect(kept.data.subscription).toMatchObject({ is_last_delivery: false });
  await renew(on(day));
  expect(await read()).toMatchObject({
    status: "ACTIVE",
    next_renewal_on: on(day, 45).toISOString().slice(0, 10),
  });
});

it("ends after one more delivery when the product is sold once only", async () => {
  const { read, subscription } = await subscribe();
  const day = subscription.next_renewal_on;
  await announce(day);
  // After the notice: the announced delivery still goes out.
  await offer([]);
  await renew(on(day));
  expect(await renewals()).toMatchObject([{ status: "PAID" }]);
  expect(await read()).toMatchObject({ status: "CANCELLED" });
});

it("tells the operator what a payment charges before it is turned off", async () => {
  const { shopper, subscription } = await subscribe();
  const bank = "local/modules/payment-sandbox";
  const charges = async () =>
    (await store.features.modules.list()).find(({ folder }) => folder === bank)!.subscriptions;
  expect(await charges()).toBe(1);
  await store.change({ "flags.subscriptions": false, "flags.oneClickBuy": false });
  expect(await store.command({ action: "turn", isOn: false, modules: [bank] })).toEqual([
    `${bank} is off`,
    expect.stringContaining("charges 1 subscriptions"),
  ]);
  expectOk(await shopper.post(`/store/subscriptions/${subscription.id}/cancel`));
  expect(await charges()).toBe(0);
});

it("lets only its customer change, skip, pause and cancel it", async () => {
  const { shopper, subscription } = await subscribe();
  const url = `/store/subscriptions/${subscription.id}`;
  const other = await store.signIn("other@example.com");
  expect((await other.post(`${url}/cancel`)).status).toBe(404);
  expect((await other.post(url, { quantity: 5 })).status).toBe(404);
  expect((await store.shopper.post(`${url}/cancel`)).status).toBe(401);
  expect((await shopper.post(url, { interval_days: 7 })).status).toBe(400);
  const changed = await shopper.post(url, { interval_days: 60, quantity: 2 });
  expect(changed.data.subscription).toMatchObject({ interval_days: 60, quantity: 2 });
  const skipped = await shopper.post(`${url}/skip`);
  expect(skipped.data.subscription.next_renewal_on > subscription.next_renewal_on).toBe(true);
  expect((await shopper.post(`${url}/pause`)).data.subscription.status).toBe("PAUSED");
  expect((await shopper.post(`${url}/resume`)).data.subscription.status).toBe("ACTIVE");
  expect((await shopper.post(`${url}/cancel`)).data.subscription.status).toBe("CANCELLED");
  expect(await store.sent("subscription_cancelled")).toHaveLength(1);
  await renew(on(subscription.next_renewal_on, 365));
  expect((await renewals()).filter(({ status }) => status === "PAID")).toEqual([]);
});

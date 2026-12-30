import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { expectOk, TestStore } from "../support/index.js";

const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR);

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await store?.close();
});

const emitted = async (name: string) =>
  (await store.events(name)).map(({ properties }) => properties as Record<string, unknown>);
const buy = async (about = {}) => {
  const items = [{ sku: "MUG", quantity: 1 }];
  const order = await store.shopper.buy(items, { provider: "sandbox", ...about });
  await store.work();
  return order;
};
const consent = (subject_id: string, MARKETING: boolean) =>
  store.shopper.post("/store/consent", {
    ...{ subject_id, policy_version: "1" },
    purposes: { ANALYTICS: true, MARKETING },
  });

it("reminds an abandoned cart three times, then gives up", async () => {
  const { lifecycle } = store.features;
  const { promotions } = store.own("promotions");
  await promotions.save(null, {
    ...{ name: "COMEBACK", status: "ACTIVE", kind: "PERCENT", value: 10, applies_to: "ITEMS" },
    ...{ is_automatic: false, currency_code: null, minimum_amount: null, minimum_currency: null },
    ...{ starts_at: null, ends_at: null, usage_limit: null, product_ids: [], category_ids: [] },
  });
  const subject = randomUUID();
  await consent(subject, true);
  await store.shopper.cart([{ sku: "MUG", quantity: 1 }], { subject });
  await lifecycle.abandonedCarts(later(0.5));
  expect(await emitted("cart.abandoned")).toHaveLength(0);
  for (const hours of [1.1, 1.2, 25, 73, 74]) await lifecycle.abandonedCarts(later(hours));
  const reminders = await emitted("cart.abandoned");
  expect(reminders.map(({ step }) => step)).toEqual([1, 2, 3]);
  expect(reminders[0]!.coupon_code).toBeUndefined();
  expect(reminders[2]!.coupon_code).toMatch(/^COMEBACK-[0-9A-Z]{8,}$/);
  await lifecycle.abandonedCarts(later(7 * 24 + 1));
  expect(await emitted("cart.lost")).toHaveLength(1);
});

it("stops the reminders of a cart that was paid", async () => {
  await buy();
  await store.features.lifecycle.abandonedCarts(later(25));
  expect(await emitted("cart.abandoned")).toHaveLength(0);
});

it("follows a delivery, then an inactive customer", async () => {
  const { lifecycle } = store.features;
  const { progress } = store.own("product-physical");
  const order = await buy();
  await progress.move(order.id, "SHIPPED", undefined, "test");
  await progress.move(order.id, "DELIVERED", undefined, "test");
  const { reviews } = store.own("reviews");
  await reviews.ask(later(13 * 24));
  expect(await emitted("review.requested")).toHaveLength(0);
  await reviews.ask(later(14 * 24 + 1));
  await reviews.ask(later(14 * 24 + 2));
  expect(await emitted("review.requested")).toHaveLength(1);
  await lifecycle.afterDelivery(later(30 * 24 + 1));
  expect(await emitted("order.cross_sell_due")).toHaveLength(1);
  await lifecycle.inactiveCustomers(later(30 * 24 + 1));
  await lifecycle.inactiveCustomers(later(37 * 24 + 1));
  expect((await emitted("customer.inactive")).map(({ step }) => step)).toEqual([1, 2]);
});

it("follows up a view only for a known visitor who agreed", async () => {
  const [known, unknown, refused] = [randomUUID(), randomUUID(), randomUUID()];
  const { id } = (await store.shopper.get("/store/products/by-handle/sample-mug")).data;
  for (const subject of [known, unknown, refused]) {
    await consent(subject, subject !== refused);
    for (let view = 0; view < 2; view++) {
      const event = {
        ...{ event_id: randomUUID(), name: "product.viewed", subject_id: subject },
        properties: { product_id: id },
      };
      expect((await store.shopper.post("/store/events", event)).status).toBe(202);
    }
  }
  for (const [subject_id, email] of [
    [known, "known@example.com"],
    [refused, "refused@example.com"],
  ]) {
    const contact = { email, locale: "en", subject_id, opt_in: false };
    expectOk(
      await store.shopper.post("/store/contacts", {
        ...{ ...contact, source: "newsletter", policy_version: "1" },
      }),
    );
  }
  const { lifecycle } = store.features;
  for (const hours of [23, 25, 26]) await lifecycle.abandonedBrowsing(later(hours));
  const events = await store.events("product.browse_abandoned");
  expect(events.map(({ subject_id }) => subject_id)).toEqual([known]);
});

it("copies the supplier's stock and warns about a cost that breaks the margin", async () => {
  const can = { ...store.supplier.capabilities(), catalog: true };
  vi.spyOn(store.supplier, "capabilities").mockReturnValue(can);
  const sync = async (stock: number, amount: number) => {
    vi.spyOn(store.supplier, "fetchCatalog").mockResolvedValue([
      { supplierSku: "S-MUG", unitCost: { amount, currencyCode: "eur" }, stock },
      { supplierSku: "S-BOWL", unitCost: { amount: 6, currencyCode: "eur" }, stock: 20 },
    ]);
    await store.own("product-physical").supplierSync.catalog();
    await store.work();
  };
  await sync(0, 4);
  expect(await store.alerts()).toEqual([]);
  const path = "/store/products/by-handle/sample-mug";
  expect((await store.shopper.get(path)).data.variants[0].inStock).toBe(false);
  const cart = await store.shopper.cart([]);
  const item = { variant_id: await store.variantId("MUG"), quantity: 1 };
  expect((await store.shopper.post(`/store/carts/${cart.id}/items`, item)).status).toBe(400);

  await sync(10, 15);
  const [alert] = await store.features.alerts.list();
  expect(await store.alerts()).toHaveLength(1);
  expect(alert!.description).toContain("MUG");
  expect(alert!.description).toContain("SET");
  expect(alert!.description).not.toContain("BOWL");
  // The store never changes a price by itself.
  expect((await store.shopper.get(path)).data.price.amount).toBe(20);
});

it("computes the margin of a product and of a day", async () => {
  const { orderChanges } = store.features;
  const { reports } = store.own("reporting");
  const variants = await reports.variants();
  const mug = variants.find(({ sku }) => sku === "MUG")!;
  const set = variants.find(({ sku }) => sku === "SET")!;
  expect(mug.price).toBe(16.67);
  expect(set.cogs - 2 * 4 - 6).toBeGreaterThan(0);
  expect(mug.breakEvenRoas).toBeCloseTo(mug.price / mug.contributionMargin, 1);

  const order = await buy();
  const today = store.today();
  const manager = await store.operator("MANAGER");
  const spend = { day: today, channel: "other", amount: 5, currency_code: "eur" };
  expectOk(await manager.post("/admin/reporting/ad-spend", { rows: [spend] }));
  // Only the module of a network brings its channel.
  const unknown = await manager.post("/admin/reporting/ad-spend", {
    rows: [{ ...spend, channel: "meta" }],
  });
  expect(unknown.data.message).toContain("give one of other");
  expectOk(await manager.post("/admin/reporting/days/notes", { day: today, cause: "New advert" }));
  const read = async () => (await reports.days(today, today))[0]!;
  const day = await read();
  expect(day).toMatchObject({
    ...{ orders: 1, cogs: 4, refunds: 0, totalAdSpend: 5 },
    note: { cause: "New advert", updatedBy: manager.id },
  });
  expect(day.revenue).toBeCloseTo(order.total / 1.2, 1);
  await orderChanges.cancel(order.id);
  await store.work();
  const cancelled = await read();
  expect(cancelled.cogs).toBe(0);
  expect(cancelled.refunds).toBeCloseTo(cancelled.revenue, 1);
});

it("shows the lowest price of the 30 days before a sale", async () => {
  const variant_id = await store.variantId("MUG");
  const day = (count: number) => new Date(Date.now() - count * 24 * HOUR);
  await store.db.deleteFrom("price_change").execute();
  await store.db
    .insertInto("price_change")
    .values([
      { variant_id, currency_code: "eur", amount: 12, on_sale: false, changed_at: day(90) },
      { variant_id, currency_code: "eur", amount: 17, on_sale: false, changed_at: day(3) },
      { variant_id, currency_code: "eur", amount: 20, on_sale: false, changed_at: day(2) },
    ])
    .execute();
  const manager = await store.operator("MANAGER");
  const sale = {
    ...{ name: "Sale", is_active: true, starts_at: null, ends_at: null },
    prices: [{ variant_id, currency_code: "eur", amount: 15 }],
  };
  expect((await manager.post("/admin/sales", sale)).status).toBe(201);
  const shown = (await store.shopper.get("/store/products/by-handle/sample-mug")).data;
  // The price of 90 days ago was still there 30 days before the sale.
  expect(shown.price).toMatchObject({ amount: 15, compareAt: 20, lowestPrior: 12 });
});

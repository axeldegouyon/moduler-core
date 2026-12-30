import { afterAll, beforeAll, expect, it } from "vitest";
import { expectOk, type Operator, SETTINGS, TestStore } from "../support/index.js";

const CLOSED = "The checkout is currently disabled. Please retry later.";
const MUG = [{ sku: "MUG", quantity: 1 }];
let store: TestStore;
let owner: Operator;

beforeAll(async () => {
  store = await TestStore.open({
    answers: { settings: { ...SETTINGS, "checkout.disabled": true } },
  });
  owner = await store.operator();
});
afterAll(() => store.close());

const change = (values: object) => owner.post("/admin/settings", { values });
const settingOf = async (key: string) => {
  const { data } = await owner.get("/admin/settings");
  return (data.settings as { key: string; value: unknown; locked: string | null }[]).find(
    (one) => one.key === key,
  )!;
};

it("lets visitors fill their cart, and orders nothing", async () => {
  const { shopper } = store;
  const { id } = await shopper.cart(MUG);
  expectOk(await shopper.ship(id));
  const paid = await shopper.post(`/store/carts/${id}/payment`, { provider: "system" });
  expect([paid.status, paid.data.message]).toEqual([400, CLOSED]);
  // What costs nothing is not ordered either.
  const { promotions } = store.own("promotions");
  const offer = (name: string, applies_to: "ITEMS" | "SHIPPING", is_automatic: boolean) =>
    promotions.save(null, {
      ...{ name, applies_to, is_automatic, status: "ACTIVE", kind: "PERCENT", value: 100 },
      ...{ currency_code: null, minimum_amount: null, minimum_currency: null },
      ...{ starts_at: null, ends_at: null, usage_limit: null, product_ids: [], category_ids: [] },
    });
  const delivery = await offer("Free delivery", "SHIPPING", true);
  await promotions.addCode(await offer("Gift", "ITEMS", false), { code: "GIFT" });
  const free = await shopper.cart(MUG, { code: "GIFT" });
  expect((await shopper.ship(free.id)).data.cart.total).toBe(0);
  const placed = await shopper.post(`/store/carts/${free.id}/complete`);
  expect([placed.status, placed.data.message]).toEqual([400, CLOSED]);
  await promotions.remove(delivery);
  const customer = await store.signIn("ana@example.com");
  const variant_id = await store.variantId("MUG");
  const bought = await customer.post("/store/one-click", { items: [{ variant_id, quantity: 1 }] });
  expect([bought.status, bought.data.message]).toEqual([400, CLOSED]);
  const { count } = await store.db
    .selectFrom("order")
    .select((row) => row.fn.countAll<number>().as("count"))
    .executeTakeFirstOrThrow();
  expect(count).toBe(0);
});

it("sells once it is open, and gives their order to those who paid before it closed", async () => {
  expectOk(await change({ "checkout.disabled": false }));
  await store.shopper.buy(MUG);
  const { id } = await store.shopper.cart(MUG);
  expectOk(await store.shopper.ship(id));
  expectOk(await store.shopper.post(`/store/carts/${id}/payment`, { provider: "system" }));
  expectOk(await change({ "checkout.disabled": true }));
  const placed = expectOk(await store.shopper.post(`/store/carts/${id}/complete`));
  expect(placed.data.status).toBe("PLACED");
});

it("closes with the last payment, and does not open without one", async () => {
  expectOk(await change({ "checkout.oneClickBuy": false }));
  for (const name of ["sandbox", "system"]) {
    expectOk(await owner.post(`/admin/modules/payment/${name}`, { is_active: false }));
  }
  expect(await settingOf("checkout.disabled")).toMatchObject({
    ...{ value: true, locked: "NEEDS_PAYMENT" },
  });
  const refused = await change({ "checkout.disabled": false });
  expect([refused.status, refused.data.message]).toEqual([
    400,
    "checkout.disabled: needs a payment that is turned on",
  ]);
});

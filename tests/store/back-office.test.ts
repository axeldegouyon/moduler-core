import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { expectOk, type Operator, TestStore } from "../support/index.js";

const DAY_MS = 86_400_000;

let store: TestStore;
let owner: Operator;
beforeEach(async () => {
  store = await TestStore.open();
  owner = await store.operator();
});
afterEach(() => store?.close());

const productId = async (handle: string) =>
  (await store.shopper.get(`/store/products/by-handle/${handle}`)).data.id as string;
const get = async (path: string) => expectOk(await owner.get(`/admin/${path}`)).data;
const post = (path: string, body: object = {}) => owner.post(`/admin/${path}`, body);

it("answers every page of the admin, and nobody else", async () => {
  const today = store.today();
  const order = await store.shopper.buy([{ sku: "MUG", quantity: 1 }]);
  await store.work();
  const pages = [
    "accounts",
    "accounts/me",
    "affiliates",
    "categories",
    "affiliates/commissions",
    "affiliates/commissions?format=csv",
    "customers",
    "disputes",
    "reporting/economics",
    "reporting/economics?format=csv",
    "emails",
    "emails/order_placed",
    "invoices",
    "logs/changes",
    "logs/sign-ins",
    "media",
    "modules",
    "notices",
    "orders",
    `orders/${order.id}`,
    `product-physical/orders/${order.id}`,
    `product-physical/orders/${order.id}/packing-slip`,
    "packages",
    "pages",
    "affiliates/payouts",
    `reporting/days?from=${today}&to=${today}`,
    `reporting/days?from=${today}&to=${today}&format=csv`,
    "products",
    `products/${await productId("sample-mug")}`,
    "promotions",
    "reviews",
    "sales",
    "search?q=mug",
    "settings",
    "setup",
    "shop",
    "product-physical/stock",
    "store",
    "subscriptions",
    "product-physical/supplier",
    "product-physical/to-ship?queue=true",
    "product-physical/suppliers",
    "product-physical/suppliers/rates",
    "themes",
    `vat?from=${today}&to=${today}`,
    "webhooks",
  ];
  const answers = await Promise.all(
    pages.map(async (page) => {
      const [known, nobody] = await Promise.all([
        owner.get(`/admin/${page}`),
        store.shopper.get(`/admin/${page}`),
      ]);
      return [page, known.status, nobody.status];
    }),
  );
  expect(answers).toEqual(pages.map((page) => [page, 200, 401]));
});

it("counts today a refund on an order of last month", async () => {
  const today = store.today();
  const order = await store.shopper.buy([{ sku: "SET", quantity: 1 }], { provider: "sandbox" });
  await store.work();
  expectOk(await post(`orders/${order.id}/refunds`, { amount: 5, key: "refund-1" }));
  await store.work();
  const past = new Date(Date.now() - 40 * DAY_MS);
  await store.db.updateTable("order").set({ created_at: past, updated_at: past }).execute();
  const { days } = await get(`reporting/days?from=${today}&to=${today}`);
  expect(days[0]).toMatchObject({ orders: 0, revenue: 0 });
  expect(days[0].refunds).toBeCloseTo(5 / 1.2, 1);
});

it("chooses the subscription intervals of a product", async () => {
  const path = `products/${await productId("sample-mug")}`;
  const read = async () => (await get(path)).product.modules.subscriptions?.intervals ?? [];
  const save = (intervals: unknown) => post(path, { modules: { subscriptions: { intervals } } });
  expect(await read()).toEqual([30, 60]);
  expect((await save([45, 14, 45])).status).toBe(204);
  expect(await read()).toEqual([14, 45]);
  for (const wrong of [[0], [7.5], ["30"], [null], "30", [3]]) {
    const { status } = await save(wrong);
    expect([wrong, status]).toEqual([wrong, 400]);
  }
  const unknown = await post("products/prod_unknown", { status: "DRAFT" });
  expect(unknown.status).toBe(404);
  expect((await save([])).status).toBe(204);
  expect(await read()).toEqual([]);
  // What is said for a module that the store does not have is never lost in silence.
  expect((await post(path, { modules: { lost: {} } })).status).toBe(400);
  // The rest of the product stays.
  expect((await get(path)).product).toMatchObject({ handle: "sample-mug", status: "PUBLISHED" });
});

it("places a queued order by hand, then enters its tracking", async () => {
  vi.spyOn(store.supplier, "placeOrder").mockRejectedValue(new Error("down"));
  const order = await store.shopper.buy([{ sku: "SET", quantity: 1 }], { provider: "sandbox" });
  await store.work();
  await store
    .tables("product-physical")
    .updateTable("supplier_order")
    .set({ handoff_status: "IN_MANUAL_QUEUE" })
    .where("order_id", "=", order.id)
    .execute();
  const [waiting] = (await get("product-physical/to-ship?queue=true")).orders;
  expect(waiting.recipient.address_1).toBe("1 Secret Street");
  const units = waiting.lines.map((line: { supplier_sku: string; quantity: number }) => [
    line.supplier_sku,
    line.quantity,
  ]);
  expect(units.sort()).toEqual([
    ["S-BOWL", 1],
    ["S-MUG", 2],
  ]);
  const placed = await post(`product-physical/to-ship/${waiting.id}/placed`, {
    supplier_ref: "PORTAL-1",
  });
  expect(placed.status).toBe(204);
  const parcel = { carrier: "Sample Post", tracking_number: "TRACK-1" };
  const stage = await post(`product-physical/orders/${order.id}/stage`, {
    stage: "SHIPPED",
    parcel,
  });
  expect(stage.status).toBe(204);
  const { order: shipped } = await get(`product-physical/orders/${order.id}`);
  expect(shipped).toMatchObject({ handoff_status: "SUBMITTED", stage: "SHIPPED" });
  expect(JSON.stringify(shipped)).toContain("TRACK-1");
  expect(shipped.recipient).toBeUndefined();
  const steps = await store.db.selectFrom("fulfilment_event").selectAll().execute();
  expect(steps.map(({ recorded_by }) => recorded_by)).toContain(owner.id);
  expect((await get("product-physical/to-ship?queue=true")).count).toBe(0);
  vi.restoreAllMocks();
});

it("maps supplier products from a CSV, or refuses the whole file", async () => {
  const header = "sku,supplier_sku,unit_cost,currency_code,stock";
  const bad = await post("product-physical/supplier/products", {
    csv: `${header}\nMUG,A,3,eur,5\nNONE,B,1,eur,`,
  });
  expect(bad.status).toBe(404);
  expect(bad.data.message).toContain("NONE");
  const costs = () =>
    store
      .tables("product-physical")
      .selectFrom("supplier_product")
      .select("supplier_sku")
      .orderBy("supplier_sku")
      .execute();
  expect(await costs()).toEqual([{ supplier_sku: "S-BOWL" }, { supplier_sku: "S-MUG" }]);
  const good = await post("product-physical/supplier/products", {
    csv: `${header}\nMUG,A-1,3.5,eur,5`,
  });
  expect(good.data.products).toBe(1);
  expect(await costs()).toEqual([{ supplier_sku: "A-1" }, { supplier_sku: "S-BOWL" }]);
  const { variants } = (await store.shopper.get("/store/products/by-handle/sample-mug")).data;
  const { data } = await store.shopper.get(
    `/store/products/${await productId("sample-mug")}/stock`,
  );
  expect(JSON.stringify(data)).toContain(variants[0].id);
});

it("credits an affiliate by their code, and exports what they are owed", async () => {
  const today = store.today();
  const promotion = {
    ...{ name: "CREATOR10", status: "ACTIVE", kind: "PERCENT", value: 10, applies_to: "ITEMS" },
    is_automatic: false,
  };
  const { id } = expectOk(await post("promotions", promotion)).data;
  expectOk(await post(`promotions/${id}/codes`, { code: "CREATOR10" }));
  const affiliate = {
    ...{ handle: "creator", display_name: "Sample Creator", contact_email: "creator@example.com" },
    codes: ["CREATOR10"],
  };
  expect((await post("affiliates", affiliate)).status).toBe(201);
  expect((await post("affiliates", affiliate)).status).toBe(409);
  const welcome = (await store.shopper.get("/store/affiliates/welcome/creator")).data;
  expect(welcome).toEqual({ affiliate: { name: "Sample Creator", code: "CREATOR10" } });

  await store.shopper.buy([{ sku: "MUG", quantity: 1 }], {
    ...{ provider: "sandbox", code: "CREATOR10" },
  });
  const { commissions } = await get("affiliates/commissions");
  // 20 minus 10 %, without 20 % VAT, at the default rate of 10 %.
  expect(commissions).toMatchObject([{ amount: 1.5, status: "PENDING" }]);
  const month = today.slice(0, 7);
  const csv = await get(`affiliates/commissions?status=PENDING&month=${month}&format=csv`);
  expect(csv).toContain("1.5");
  expect(await get("affiliates/commissions?status=PAID&month=2020-01")).toEqual({
    commissions: [],
  });
  expect((await store.shopper.get("/store/affiliates/me")).status).toBe(401);
  const portal = await store.signIn("creator@example.com", "affiliate");
  const { data: me } = await portal.get("/store/affiliates/me");
  expect(me).toMatchObject({
    codes: ["CREATOR10"],
    totals: [{ currency_code: "eur", status: "PENDING", amount: 1.5 }],
  });
  expect(JSON.stringify(me)).not.toMatch(/order_|shopper@/);
});

it("manages webhook endpoints without showing a secret twice", async () => {
  const endpoint = {
    ...{ url: "https://crm.example.com/hook", event_types: ["order.placed"] },
    purpose: "OPERATIONS",
  };
  const local = ["http://crm.example.com", "https://10.0.0.1/x", "https://localhost/x"];
  for (const url of [...local, "https://169.254.169.254/latest", "https://a:b@example.com"]) {
    expect([url, (await post("webhooks", { ...endpoint, url })).status]).toEqual([url, 400]);
  }
  // What people do needs their consent, which only a marketing webhook looks at.
  const followed = { ...endpoint, event_types: ["cart.abandoned"], purpose: "OPERATIONS" };
  expect((await post("webhooks", followed)).status).toBe(400);
  const created = expectOk(await post("webhooks", endpoint)).data;
  const listed = await get("webhooks");
  expect(JSON.stringify(listed)).not.toContain("secret");
  expect(listed.endpoints[0].updated_by).toBe(owner.id);
  await store.shopper.buy([{ sku: "MUG", quantity: 1 }]);
  const [delivery] = (await get(`webhooks/${created.id}/deliveries`)).deliveries;
  expect(delivery).toMatchObject({ name: "order.placed", status: "PENDING" });
  // Nobody listens at this address, and the operator is told so.
  const tested = await post(`webhooks/${created.id}/try`);
  expect(tested.data).toEqual({ is_accepted: false, response_code: null });
  const rotated = (await post(`webhooks/${created.id}/secret`)).data.secret;
  expect(rotated).not.toBe(created.secret);
  expect((await owner.delete(`/admin/webhooks/${created.id}`)).status).toBe(204);
  expect((await get("webhooks")).endpoints).toEqual([]);
});

it("finds an order, a customer and a product from one field", async () => {
  await store.shopper.buy([{ sku: "MUG", quantity: 1 }]);
  const kinds = async (q: string) =>
    (await get(`search?q=${encodeURIComponent(q)}`)).results.map(
      ({ kind }: { kind: string }) => kind,
    );
  expect(await kinds("shopper@example.com")).toEqual(["ORDER", "CUSTOMER"]);
  expect(await kinds("sample mug")).toEqual(["PRODUCT"]);
  // Nothing is a joker.
  expect(await kinds("%%")).toEqual([]);
});

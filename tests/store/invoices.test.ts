import { afterEach, beforeEach, expect, it } from "vitest";
import { type Purchase, TestStore } from "../support/index.js";

const year = new Date().getFullYear();

let store: TestStore;
beforeEach(async () => {
  store = await TestStore.open();
});
afterEach(() => store?.close());

const buy = async (about: Purchase = {}, quantity = 2) => {
  const items = [{ sku: "MUG", quantity }];
  const order = await store.shopper.buy(items, { provider: "sandbox", ...about });
  await store.work();
  return order;
};

it("sends the invoice with the confirmation and a credit note with the refund", async () => {
  const order = await buy({ locale: "fr" });
  const { invoices } = store.features;
  const [invoice] = await invoices.ofOrder(order.id);
  expect(invoice).toMatchObject({
    ...{ type: "INVOICE", number: `${year}-000001`, total: order.total },
    ...{ country_code: "fr", currency_code: "eur", vat: [{ rate: 20 }] },
    content: {
      orderNumber: order.order_number,
      items: [{ quantity: 2, rate: 20 }, { isShipping: true }],
    },
  });
  expect(store.inbox.filesOf("order_placed")).toEqual([`${year}-000001.pdf`]);

  const support = await store.operator("SUPPORT");
  const refund = { amount: 5, key: "form_1" };
  expect((await support.post(`/admin/orders/${order.id}/refunds`, refund)).status).toBe(201);
  await store.work();
  const [, note] = await invoices.ofOrder(order.id);
  expect(note).toMatchObject({ type: "CREDIT_NOTE", number: `CN-${year}-000001`, total: 5 });
  expect(store.inbox.filesOf("order_refunded")).toEqual([`CN-${year}-000001.pdf`]);
});

it("cannot change or lose an issued invoice", async () => {
  await buy();
  const { db } = store;
  const frozen = "cannot be changed";
  await expect(db.updateTable("invoice").set({ total: 1 }).execute()).rejects.toThrow(frozen);
  await expect(db.updateTable("invoice_vat_line").set({ rate: 0 }).execute()).rejects.toThrow(
    frozen,
  );
  await expect(db.deleteFrom("invoice").execute()).rejects.toThrow();
});

it("credits the whole of a cancelled order", async () => {
  const order = await buy({}, 1);
  await store.features.orderChanges.cancel(order.id);
  await store.work();
  await store.features.settlement.followAll();
  await store.work();
  const documents = await store.features.invoices.ofOrder(order.id);
  expect(documents.map(({ type }) => type)).toEqual(["INVOICE", "CREDIT_NOTE"]);
  expect(documents[0]!.total).toBe(documents[1]!.total);
});

it("gives a document only to the customer who has the link of its order", async () => {
  const { shopper, features } = store;
  const order = await buy();
  const other = await buy({ email: "other@example.com" });
  const [invoice] = await features.invoices.ofOrder(order.id);
  const { links } = features;
  const token = links.sign("order-status", order.id, 1);
  const status = await shopper.post("/store/order-status", { token });
  expect(status.data.order.documents).toMatchObject([{ number: invoice!.number }]);
  const looked = await shopper.post("/store/order-status", {
    ...{ order_number: order.order_number, email: "shopper@example.com" },
  });
  expect(looked.data.order.documents).toBeUndefined();

  const read = (body: object) => shopper.post("/store/order-status/documents", body);
  const { data } = await read({ token, number: invoice!.number });
  expect(Buffer.from(data.document.content, "base64").subarray(0, 5).toString()).toBe("%PDF-");
  const others = links.sign("order-status", other.id, 1);
  expect((await read({ token: others, number: invoice!.number })).status).toBe(404);
  const withdrawal = links.sign("withdrawal", order.id, 1);
  expect((await read({ token: withdrawal, number: invoice!.number })).status).toBe(404);
});

it("lists, downloads and corrects invoices, and exports the VAT per country", async () => {
  const french = await buy();
  await buy({ country: "be" });
  const manager = await store.operator("MANAGER");
  const support = await store.operator("SUPPORT");
  const correction = { order_id: french.id, amount: 2, comment: "Agreed", key: "form_1" };
  const post = (body: object, who = manager) => who.post("/admin/invoices", body);
  expect((await post(correction, support)).status).toBe(403);
  expect((await post(correction)).status).toBe(201);
  expect((await post(correction)).status).toBe(201);
  expect((await post({ ...correction, amount: 9999, key: "form_2" })).status).toBe(400);
  expect((await post({ ...correction, amount: -1, key: "form_3" })).status).toBe(400);

  expect((await manager.get("/admin/invoices")).data.count).toBe(3);
  const found = (await support.get(`/admin/invoices?order_id=${french.id}`)).data.invoices;
  expect(found).toHaveLength(2);
  const file = await support.get(`/admin/invoices/${found[0].id}`);
  expect(file.headers.get("content-type")).toBe("application/pdf");

  const period = `from=${year}-01-01&to=${year}-12-31`;
  expect((await support.get(`/admin/vat?${period}`)).status).toBe(403);
  const { totals } = (await manager.get(`/admin/vat?${period}`)).data;
  expect(totals.map((row: Record<string, unknown>) => [row.country_code, row.rate])).toEqual([
    ["be", 21],
    ["fr", 20],
  ]);
  expect(totals[1].net + totals[1].vat).toBeCloseTo(french.total - 2, 2);
  const csv = await manager.get(`/admin/vat?${period}&format=csv`);
  expect(csv.data.split("\r\n")).toHaveLength(3);
  expect((await manager.get("/admin/vat?from=2026-02-01&to=2026-01-01")).status).toBe(400);
});

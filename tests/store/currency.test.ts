import { afterEach, expect, it } from "vitest";
import { CATALOG, SETTINGS, SETUP, TestStore } from "../support/index.js";

/** The sample catalog, whose prices are in yen: an amount there has no decimals. */
const catalog = JSON.parse(
  JSON.stringify(CATALOG)
    .replaceAll(/"prices":\{"eur":([\d.]+)\}/g, (_all, price: string) => {
      return `"prices":{"jpy":${Number(price) * 151}}`;
    })
    .replaceAll(/"unitCost":([\d.]+)/g, (_all, cost: string) => `"unitCost":${Number(cost) * 151}`)
    .replaceAll('"currency":"eur"', '"currency":"jpy"'),
) as typeof CATALOG;

const TOKYO = "Asia/Tokyo";
const region = {
  ...{ id: "jp", name: "Japan", currency: "jpy", countries: ["jp"], vatRates: { jp: 10 } },
  ...{ reducedVatRates: { jp: 8 }, defaultLocale: "en" },
};

let store: TestStore;
afterEach(() => store?.close());

it("sells, invoices, refunds and reports in a currency without decimals", async () => {
  store = await TestStore.open({
    catalog,
    answers: {
      setup: { ...SETUP, defaultRegion: "jp", locales: ["en"], regions: [region] },
      settings: {
        ...{ ...SETTINGS, "identity.timeZone": TOKYO },
      },
    },
  });
  const { shopper, features } = store;
  await store.adjust("product-physical", {
    ...{ freeOver: { jpy: 1_000_000 }, price: { type: "markup", percent: 0, fixed: 100 } },
  });
  await store.own("product-physical").supplierDesk.setExternal(false);
  const owner = await store.operator();
  const get = async (path: string) => (await owner.get(`/admin/${path}`)).data;
  const order = await shopper.buy([{ sku: "MUG", quantity: 3 }], {
    ...{ country: "jp", locale: "en", method: "standard", provider: "sandbox" },
  });
  await store.work();
  const refund = { amount: 1001, key: "form_1" };
  expect((await owner.post(`/admin/orders/${order.id}/refunds`, refund)).status).toBe(201);
  const half = { amount: 0.5, key: "form_2" };
  expect((await owner.post(`/admin/orders/${order.id}/refunds`, half)).status).toBe(400);
  await store.work();
  const documents = await features.invoices.ofOrder(order.id);
  expect(documents.map(({ total }) => total)).toEqual([order.total, 1001]);
  const written = documents.flatMap(({ total, vat }) => [
    total,
    ...vat.flatMap((line) => [line.net, line.vat]),
  ]);
  expect(written.filter((amount) => !Number.isInteger(amount))).toEqual([]);

  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: TOKYO }).format(new Date());
  const pnl = await get("reporting/days");
  expect(pnl).toMatchObject({ to: today, currency_code: "jpy" });
  expect(pnl.days).toHaveLength(30);
  const day = pnl.days.find((row: { orders: number }) => row.orders === 1);
  expect([day.day, Number.isInteger(day.revenue)]).toEqual([today, true]);
  const { variants, currency_code } = await get("reporting/economics");
  const mug = variants.find((row: { sku: string }) => row.sku === "MUG");
  expect([currency_code, Number.isInteger(mug.price)]).toEqual(["jpy", true]);
});

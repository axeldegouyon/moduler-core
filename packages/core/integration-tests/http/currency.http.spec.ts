import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import sample from "../app/catalog.json";
import {
  adminHeaders,
  APP,
  eventually,
  getRuntime,
  MODULES,
  seedStore,
  SETTINGS,
  SETUP,
  Shopper,
  TEST_ENV,
} from "./helpers";

/** The sample catalog, whose prices are in yen: an amount there has no decimals. */
const catalog = JSON.parse(
  JSON.stringify(sample)
    .replaceAll(
      /"(prices|unitCost)":(?:\{"eur":([\d.]+)\}|([\d.]+))/g,
      (_all, key: string, price?: string, cost?: string) =>
        key === "prices"
          ? `"prices":{"jpy":${Number(price) * 151}}`
          : `"unitCost":${Number(cost) * 151}`,
    )
    .replaceAll('"currency":"eur"', '"currency":"jpy"'),
) as unknown;

const TOKYO = "Asia/Tokyo";
const region = {
  ...{ id: "jp", name: "Japan", currency: "jpy", countries: ["jp"], vatRates: { jp: 10 } },
  defaultLocale: "en",
};
const answers = {
  setup: { ...SETUP, defaultRegion: "jp", locales: ["en"], regions: [region] },
  settings: { ...SETTINGS, "shipping.freeOver": { jpy: 1_000_000 }, "identity.timeZone": TOKYO },
  modules: MODULES.filter(({ family }) => family !== "supplier"),
};

medusaIntegrationTestRunner({
  cwd: APP,
  medusaConfigFile: APP,
  env: TEST_ENV,
  testSuite: ({ api, getContainer }) => {
    it("sells, invoices, refunds and reports in a currency without decimals", async () => {
      const container = getContainer();
      const { publishableKey } = await seedStore(container, catalog, answers);
      const shopper = new Shopper(api, publishableKey);
      const { config } = await adminHeaders(container);
      const get = async (path: string) => (await api.get(`/admin/moduler/${path}`, config)).data;
      const runtime = await getRuntime(container);
      const order = await shopper.buy([{ sku: "MUG", quantity: 3 }], {
        country: "jp",
        method: "standard",
      });
      await runtime.lifecycle.captureAndRoute(order.id);
      const [invoice] = await runtime.invoices.settle(order.id);
      expect(Number(invoice!.total)).toBe(order.total);

      const { payments } = (await runtime.orders.read(order.id))!;
      const refund = { amount: 1001 };
      const path = `/admin/payments/${payments[0]!.id}/refund`;
      expect((await api.post(path, refund, config)).status).toBe(200);
      const documents = await eventually(async () => {
        const all = await runtime.invoices.settle(order.id);
        return all.length === 2 && all;
      });
      expect(Number(documents[1]!.total)).toBe(1001);
      const written = documents.flatMap(({ total, vat_lines }) => [
        Number(total),
        ...vat_lines.flatMap((line) => [Number(line.net_amount), Number(line.vat_amount)]),
      ]);
      expect(written.filter((amount) => !Number.isInteger(amount))).toEqual([]);

      const today = new Intl.DateTimeFormat("sv-SE", { timeZone: TOKYO }).format(new Date());
      const pnl = await get("pnl");
      expect(pnl).toMatchObject({ to: today, currency_code: "jpy" });
      expect(pnl.days).toHaveLength(30);
      const day = pnl.days.find((row: { orders: number }) => row.orders === 1);
      expect([day.day, Number.isInteger(day.revenue)]).toEqual([today, true]);
      const { variants, currency_code } = await get("economics");
      const mug = variants.find((row: { sku: string }) => row.sku === "MUG");
      expect([currency_code, Number.isInteger(mug.price)]).toEqual(["jpy", true]);
    });
  },
});

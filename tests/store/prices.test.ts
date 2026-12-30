import type { StoreSetupInput } from "@moduler/contracts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { expectOk, type Operator, SETUP, TestStore } from "../support/index.js";

let store: TestStore;
let owner: Operator;
let mug: { id: string; variant: string };

const [fr] = SETUP.regions!;
/** France and Belgium in euros, and the United States in dollars. */
const REGIONS: StoreSetupInput["regions"] = [
  { ...fr!, countries: ["fr", "be"], vatRates: { fr: 20, be: 21 } },
  {
    ...{ id: "us", name: "United States", countries: ["us"], currency: "usd" },
    ...{ defaultLocale: "en-US", vatRates: { us: 0 } },
  },
];

beforeAll(async () => {
  store = await TestStore.open({
    answers: { setup: { ...SETUP, regions: REGIONS, locales: ["en", "fr", "fr-BE", "en-US"] } },
  });
  owner = await store.operator();
  const variant = await store.variantId("MUG");
  const { product_id } = await store.db
    .selectFrom("variant")
    .select("product_id")
    .where("id", "=", variant)
    .executeTakeFirstOrThrow();
  mug = { id: product_id, variant };
});
afterAll(() => store.close());

const change = (values: object) => owner.post("/admin/settings", { values });
/** What the page of the mug shows in a language. */
const page = async (locale: string) =>
  (await store.features.shopCatalog.product({ id: mug.id }, locale))!.variants[0]!;
/** What the list of the products shows in a language. */
const listed = async (locale: string) => {
  const query = { limit: 50, offset: 0, ids: [mug.id] };
  return (await store.features.shopCatalog.list(locale, query)).products[0]!.price?.amount;
};

it("has no price where nobody typed one, and says which rate it lacks", async () => {
  expect((await page("en-US")).price).toBeNull();
  const refused = await change({ "prices.method": "converted" });
  expect([refused.status, refused.data.message]).toEqual([
    400,
    "prices.rates.usd: is required to convert the prices",
  ]);
  const { data } = await owner.get("/admin/settings");
  const asked = (key: string) =>
    (data.settings as { key: string; options?: string[] }[]).find((one) => one.key === key);
  expect(asked("prices.rates")?.options).toEqual(["usd"]);
  expect(asked("prices.countries")?.options).toEqual(["fr", "be", "us"]);
});

it("converts the prices of the main currency, on the page as in the cart", async () => {
  expectOk(
    await change({
      ...{ "prices.method": "converted", "prices.rates": { usd: 1.1 } },
      ...{ "prices.roundTo": { usd: 1 }, "prices.takeOff": { usd: 0.01 } },
    }),
  );
  const { price, tiers } = await page("en-US");
  expect(price).toMatchObject({ amount: 21.99, currency: "usd" });
  expect(tiers).toEqual([
    { from: 2, amount: 19.99 },
    { from: 3, amount: 17.99 },
  ]);
  expect(await listed("en-US")).toBe(21.99);
  expect((await page("fr")).price).toMatchObject({ amount: 20, currency: "eur" });
  const items = [{ sku: "MUG", quantity: 2 }];
  const cart = await store.shopper.cart(items, { country: "us" });
  expect([cart.currency, cart.items[0]!.unit_price]).toEqual(["usd", 19.99]);
  const { data } = await owner.get("/admin/store");
  expect(data).toMatchObject({ currencies: ["eur", "usd"], price_currencies: ["eur"] });
});

it("shows the price of the country of the page, and charges the one of the address", async () => {
  expectOk(await change({ "prices.countries": { be: 1.25 } }));
  expect((await page("fr-BE")).price?.amount).toBe(25);
  expect(await listed("fr-BE")).toBe(25);
  expect((await page("fr")).price?.amount).toBe(20);
  const one = [{ sku: "MUG", quantity: 1 }];
  const { data } = await store.shopper.post("/store/carts?locale=fr-BE");
  const url = `/store/carts/${data.cart.id}/items`;
  const added = await store.shopper.post(url, { variant_id: mug.variant, quantity: 1 });
  expect(added.data.cart.items[0].unit_price).toBe(25);
  const french = await store.shopper.cart(one, { country: "fr", locale: "fr-BE" });
  expect(french.items[0]!.unit_price).toBe(20);
});

it("keeps how the prices were made, for the lowest price before a sale", async () => {
  const { prices } = store.features;
  const past = new Date(Date.now() - 20 * 86_400_000);
  await store.db.updateTable("price_change").set({ changed_at: past }).execute();
  const ends_at = new Date(Date.now() + 3_600_000);
  await prices.saveSale(null, {
    ...{ name: "Winter", is_active: true, starts_at: null, ends_at },
    prices: [{ variant_id: mug.variant, currency_code: "eur", amount: 10 }],
  });
  // Until today, a dollar was typed by hand: nobody saw another price than those of today.
  expect((await page("en-US")).price).toMatchObject({ amount: 10.99, compareAt: 21.99 });
  expect((await page("fr-BE")).price).toMatchObject({
    ...{ amount: 12.5, compareAt: 25, lowestPrior: 20 },
  });
  const rows = await store.db.selectFrom("price_rule").selectAll().orderBy("changed_at").execute();
  expect(rows.map(({ rules }) => [rules.method, rules.countries])).toEqual([
    ["price_per_currency", {}],
    ["converted", {}],
    ["converted", { be: 1.25 }],
  ]);
});

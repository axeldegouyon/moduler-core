import { beforeAll, afterAll, expect, it } from "vitest";
import type { ProductInput } from "../../packages/core/src/catalog/products.js";
import { countsRequests, TestStore } from "../support/index.js";

let store: TestStore;
beforeAll(async () => {
  store = await TestStore.open({
    ...{ catalog: null, answers: { setup: SETUP, settings: {} } },
    env: countsRequests(),
  });
});
afterAll(() => store?.close());

const SETUP = {
  locales: ["en", "fr", "fr-BE"],
  regions: [
    {
      id: "main",
      name: "Europe",
      currency: "eur",
      countries: ["fr", "be"],
      defaultLocale: "en",
      vatRates: { fr: 20, be: 21 },
    },
  ],
  defaultRegion: "main",
};
const SAFETY = {
  manufacturer_name: "Maker",
  manufacturer_address: "1 Street, Paris",
  manufacturer_country: "fr",
  identifier: "M-1",
  warnings: { en: "Hot", fr: "Chaud", "fr-BE": "Chaud" },
};
/** @param fields What the store keeps of a variant to ship it. @returns It, as a form sends it. */
const kept = (fields: { weightG?: number; stock?: number }) => ({ physical: fields });
let number = 0;
/** Writes what a simple product has. */
const productOf = (over: Partial<ProductInput> = {}): ProductInput => {
  number += 1;
  return {
    status: "PUBLISHED",
    texts: { en: { title: `Lamp ${number}` }, fr: { title: `Lampe ${number}` } },
    safety: SAFETY,
    variants: [
      {
        sku: `LAMP-${number}`,
        options: {},
        modules: kept({ weightG: 500, stock: 3 }),
        prices: [
          { currency_code: "eur", min_quantity: 1, amount: 20 },
          { currency_code: "eur", min_quantity: 5, amount: 15 },
        ],
      },
    ],
    ...over,
  };
};
const create = (over?: Partial<ProductInput>) =>
  store.features.products.save(null, productOf(over), "operator");

it("shows a product in the language and the currency of the page", async () => {
  const { shopCatalog } = store.features;
  const id = await create({
    texts: {
      en: { title: "Table lamp", subtitle: "Small", attributes: { color: "red", watts: 5 } },
      fr: { title: "Lampe de table", attributes: { color: "rouge" } },
    },
    options: [
      {
        title: "Size",
        translations: { fr: "Taille" },
        values: [{ value: "Small", translations: { fr: "Petite" } }, { value: "Large" }],
      },
    ],
    variants: ["Small", "Large"].map((size, index) => ({
      sku: `TL-${size}`,
      options: { Size: size },
      modules: kept({ weightG: 300, stock: index === 0 ? 2 : 0 }),
      prices: [{ currency_code: "eur", min_quantity: 1, amount: 30 + index }],
    })),
  });
  const product = (await shopCatalog.product({ id }, "fr-BE"))!;
  expect(product).toMatchObject({
    title: "Lampe de table",
    subtitle: "Small",
    path: "lampe-de-table",
    paths: { en: "table-lamp", fr: "lampe-de-table", "fr-BE": "lampe-de-table" },
    price: { amount: 30, currency: "eur", compareAt: null },
    hasSeveralPrices: true,
    inStock: true,
    attributes: { color: "rouge", watts: 5 },
    options: [{ title: "Taille", values: ["Petite", "Large"] }],
    safety: { warnings: "Chaud" },
  });
  expect(product.variants).toMatchObject([
    // A variant without a title of its own takes the words of its choices, in each language.
    { title: "Petite", options: { Taille: "Petite" }, inStock: true },
    { title: "Large", options: { Taille: "Large" }, inStock: false },
  ]);
  const { products } = await shopCatalog.list("en", { ids: [id], limit: 10, offset: 0 });
  expect(products).toMatchObject([{ title: "Table lamp", path: "table-lamp" }]);
  expect(await shopCatalog.product({ id: "prod_unknown" }, "en")).toBeNull();
});

it("never publishes what the law or the shipping refuses", async () => {
  await expect(create({ safety: undefined })).rejects.toThrow(/safety information is incomplete/);
  const { warnings: _w, ...info } = SAFETY;
  await expect(create({ safety: { ...info, warnings: { en: "Hot" } } })).rejects.toThrow(
    /warnings\.fr/,
  );
  await expect(create({ safety: { ...SAFETY, manufacturer_country: "cn" } })).rejects.toThrow(
    /responsible_person_name/,
  );
  await expect(create({ variants: [{ sku: "LIGHT", options: {} }] })).rejects.toThrow(
    /without a weight: LIGHT/,
  );
  await expect(create({ variants: [] })).rejects.toThrow(/nothing to sell/);
  await expect(create({ modules: { lost: {} } })).rejects.toThrow(/lost is not turned on/);
});

it("keeps the links to a product whose address changes, until another takes it", async () => {
  const { addresses, products } = store.features;
  const first = await create({ texts: { en: { title: "Blue mug" }, fr: { title: "Tasse" } } });
  const second = await create({ texts: { en: { title: "Blue mug" }, fr: { title: "Tasse" } } });
  expect(await addresses.locate("PRODUCT", "blue-mug-2", "en")).toEqual({
    id: second,
    locale: "en",
  });
  // The same address in another language leads to its page there.
  expect(await addresses.locate("PRODUCT", "tasse", "en")).toEqual({ id: first, locale: "fr" });
  await products.save(first, { texts: { en: { path: "mug" } } }, "operator");
  expect(await addresses.locate("PRODUCT", "blue-mug", "en")).toEqual({ id: first, locale: "en" });
  await expect(
    products.save(second, { texts: { en: { path: "mug" } } }, "operator"),
  ).rejects.toThrow('Another product (en) has the address "mug"');
  await expect(
    products.save(second, { texts: { en: { path: "A mug!" } } }, "operator"),
  ).rejects.toThrow(/cannot be an address/);
  await products.save(second, { texts: { en: { path: "blue-mug" } } }, "operator");
  expect(await addresses.locate("PRODUCT", "blue-mug", "en")).toEqual({ id: second, locale: "en" });
  await products.remove(second);
  expect(await addresses.locate("PRODUCT", "blue-mug", "en")).toEqual({ id: first, locale: "en" });
});

it("gives a country a text of its own, then takes it back", async () => {
  const { products } = store.features;
  const id = await create({ texts: { en: { title: "Sock" }, fr: { title: "Chaussette" } } });
  const belgium = { "fr-BE": { title: "Bas" } };
  await products.save(id, { texts: belgium }, "operator");
  expect((await products.read(id)).texts["fr-BE"]).toMatchObject({
    title: "Bas",
    path: "chaussette",
  });
  await products.save(id, { texts: { "fr-BE": { title: null } } }, "operator");
  expect(Object.keys((await products.read(id)).texts)).toEqual(["en", "fr"]);
  await expect(
    products.save(id, { texts: { de: { title: "Socke" } } }, "operator"),
  ).rejects.toThrow("The store has no language de");
});

it("keeps the variants that stay, and refuses what is taken", async () => {
  const { products } = store.features;
  const id = await create();
  const { variants } = await products.read(id);
  const again = { ...variants[0]!, options: {}, modules: undefined };
  await products.save(id, { variants: [again] }, "operator");
  const after = await products.read(id);
  expect(after.variants[0]!.id).toBe(variants[0]!.id);
  expect(after.variants[0]).toMatchObject({ available: 3, modules: kept({ stock: 3 }) });
  expect(after.variants[0]!.prices).toHaveLength(2);
  await expect(
    create({ variants: [{ sku: after.variants[0]!.sku, options: {} }] }),
  ).rejects.toThrow("Another variant has this SKU");
});

it("never serves a former price once it is saved", async () => {
  const { products, shopCatalog } = store.features;
  const id = await create();
  const price = async () => (await shopCatalog.product({ id }, "en"))!.price!.amount;
  const [variant] = (await products.read(id)).variants;
  for (const amount of [21, 22, 23]) {
    const prices = [{ currency_code: "eur", min_quantity: 1, amount }];
    await products.save(
      id,
      { variants: [{ ...variant!, options: {}, modules: undefined, prices }] },
      "operator",
    );
    expect(await price()).toBe(amount);
    const { products: list } = await shopCatalog.list("en", { limit: 50, offset: 0 });
    expect(list.find((one) => one.id === id)!.price!.amount).toBe(amount);
  }
});

it("shows a sale with the lowest price of the 30 days before it", async () => {
  const { products, prices, shopCatalog } = store.features;
  const id = await create();
  const [variant] = (await products.read(id)).variants;
  const { db } = store;
  await db
    .updateTable("price_change")
    .set({ changed_at: new Date(Date.now() - 40 * 86_400_000) })
    .where("variant_id", "=", variant!.id)
    .execute();
  const change = (amount: number) =>
    products.save(
      id,
      {
        variants: [
          {
            ...variant!,
            options: {},
            modules: undefined,
            prices: [{ currency_code: "eur", min_quantity: 1, amount }],
          },
        ],
      },
      "operator",
    );
  await change(18);
  await change(25);
  const sale = {
    name: "Winter",
    is_active: true,
    starts_at: null,
    ends_at: new Date(Date.now() + 3_600_000),
    prices: [{ variant_id: variant!.id, currency_code: "eur", amount: 16.999 }],
  };
  const saleId = await prices.saveSale(null, sale);
  const price = async () => (await shopCatalog.product({ id }, "en"))!.price;
  expect(await price()).toEqual({ amount: 17, currency: "eur", compareAt: 25, lowestPrior: 18 });
  // The job that ends it is waiting.
  await db.updateTable("price_list").set({ ends_at: new Date() }).execute();
  await store.work(true);
  expect(await price()).toEqual({
    amount: 25,
    currency: "eur",
    compareAt: null,
    lowestPrior: null,
  });
  await prices.deleteSale(saleId);
  await expect(prices.saveSale(null, { ...sale, starts_at: sale.ends_at })).rejects.toThrow(
    "A sale must end after it starts",
  );
});

it("sells a bundle while its parts are there", async () => {
  const { products, shopCatalog } = store.features;
  const { stock } = store.own("product-physical");
  const partId = await create();
  const [part] = (await products.read(partId)).variants;
  const id = await create({
    variants: [
      {
        sku: "PAIR",
        options: {},
        prices: [{ currency_code: "eur", min_quantity: 1, amount: 35 }],
        components: [{ variant_id: part!.id, quantity: 2 }],
      },
    ],
  });
  const bundle = (await shopCatalog.product({ id }, "en"))!;
  expect(bundle.variants[0]).toMatchObject({
    inStock: true,
    components: [{ product_id: partId, quantity: 2 }],
  });
  const location_id = await stock.mainPlace();
  await stock.set([{ variant_id: part!.id, location_id, on_hand: 1 }]);
  expect((await shopCatalog.product({ id }, "en"))!.inStock).toBe(false);
  expect((await shopCatalog.product({ id: partId }, "en"))!.inStock).toBe(true);
  await expect(products.remove(partId)).rejects.toThrow("The bundle PAIR holds it");
  await expect(
    create({
      variants: [
        {
          sku: "BUNDLE-OF-BUNDLES",
          options: {},
          components: [{ variant_id: bundle.variants[0]!.id, quantity: 1 }],
        },
      ],
    }),
  ).rejects.toThrow("A bundle only holds variants that are not bundles");
});

it("shows the tree of the published categories", async () => {
  const { categories, shopCatalog } = store.features;
  const parent = await categories.save(null, {
    is_published: true,
    texts: { en: { name: "Home" }, fr: { name: "Maison", seo_title: "Tout pour la maison" } },
  });
  const child = await categories.save(null, {
    is_published: true,
    parent_id: parent,
    texts: { en: { name: "Lights" } },
  });
  await categories.save(null, { texts: { en: { name: "Hidden" } } });
  const id = await create({ category_ids: [child] });
  const list = await shopCatalog.categories("fr");
  expect(list).toMatchObject([
    {
      name: "Maison",
      path: "maison",
      children: [{ id: child, name: "Lights", path: "lights" }],
      seo: { title: "Tout pour la maison" },
    },
    { name: "Lights", parent: { id: parent } },
  ]);
  const { count } = await shopCatalog.list("en", { category: child, limit: 1, offset: 0 });
  expect(count).toBe(1);
  expect((await shopCatalog.product({ id }, "fr"))!.categories).toMatchObject([{ id: child }]);
  await expect(categories.save(parent, { parent_id: child })).rejects.toThrow(
    "A category cannot be inside itself",
  );
  await expect(categories.remove(parent)).rejects.toThrow(/inside it first/);
  await categories.remove(child);
  expect(await shopCatalog.categories("en")).toHaveLength(1);
  expect((await shopCatalog.product({ id }, "en"))!.categories).toEqual([]);
});

it("finds a product by any of its words", async () => {
  const id = await create({
    texts: { en: { title: "Walnut desk" }, fr: { title: "Bureau noyer" } },
  });
  const { products } = store.features;
  const find = async (q: string) =>
    (await products.list({ q, limit: 10, offset: 0 })).products.map((product) => product.id);
  expect(await find("noyer")).toEqual([id]);
  expect(await find("desk WALNUT")).toEqual([id]);
  await products.remove(id);
  expect(await find("noyer")).toEqual([]);
});

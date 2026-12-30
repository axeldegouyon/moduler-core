import type { StoreSetupInput } from "@moduler/contracts";

/** A store in two countries, each with its region. */
export const SETUP: Partial<StoreSetupInput> = {
  defaultRegion: "fr",
  defaultLocale: "en",
  locales: ["en", "fr", "en-BE"],
  regions: [
    {
      ...{ id: "fr", name: "France", countries: ["fr"], currency: "eur", defaultLocale: "fr" },
      ...{ vatRates: { fr: 20 }, reducedVatRates: { fr: 5.5 } },
    },
    {
      ...{ id: "be", name: "Belgium", countries: ["be"], currency: "eur", defaultLocale: "en-BE" },
      ...{ vatRates: { be: 21 }, reducedVatRates: {} },
    },
  ],
};

/** A store that uses every feature. */
export const SETTINGS = {
  "identity.legalEntity.address": "1 Example Street, Paris",
  /** High, because every request of a test comes from one address. */
  "security.requestsPerMinute": 1000,
  "retention.orders.automatic": true,
  "checkout.oneClickBuy": true,
};

/** What its features do differently from a new store, by name. */
export const FEATURE_SETTINGS: Readonly<Record<string, Record<string, unknown>>> = {
  affiliates: { payoutMinimum: 1, payoutProviders: ["sandbox"] },
  physical: {
    price: { type: "markup", percent: 0, fixed: 1 },
    ...{ freeOver: { eur: 100 }, packagingAllowanceG: 100 },
  },
  promotions: { cartAbandonedOffer: "COMEBACK" },
  subscriptions: { discountPercent: 10 },
};

/** @param identifier Of a product. @returns What the law asks to say of it. */
const safety = (identifier: string, warnings: { en: string; fr: string }) => ({
  ...{ manufacturerName: "Sample Maker", manufacturerAddress: "2 Example Road, Lyon" },
  ...{ manufacturerCountry: "fr", identifier, warnings },
});

/** @param sku What the supplier calls it. @param unitCost What one costs. @returns What it is there. */
const cost = (sku: string, unitCost: number) => ({ sku, unitCost, currency: "eur" });

/** A mug with tiers, a bowl, and a bundle of both. */
export const CATALOG = {
  attributes: [{ key: "materials", label: "Materials", type: "list" }],
  categories: [
    { handle: "tableware", name: "Tableware" },
    {
      ...{ handle: "cups", name: "Cups", parent: "tableware" },
      translations: { fr: { name: "Tasses" } },
    },
  ],
  words: { fr: { Mug: "Tasse" } },
  products: [
    {
      ...{ handle: "sample-mug", title: "Sample mug", categories: ["cups"] },
      attributes: { materials: ["stoneware"] },
      translations: { fr: { title: "Tasse d'exemple", attributes: { materials: ["grès"] } } },
      modules: { subscriptions: { intervals: [30, 60] } },
      safety: safety("MUG-2026", { en: "Hot content.", fr: "Contenu chaud." }),
      claims: [
        { locale: "en", text: "Dishwasher safe", evidence: "TEST-1" },
        { locale: "en", text: "Unbreakable" },
      ],
      variants: [
        {
          ...{ sku: "MUG", title: "Mug", prices: { eur: 20 } },
          tiers: [
            { from: 2, prices: { eur: 18 } },
            { from: 3, prices: { eur: 16 } },
          ],
          modules: { physical: { weightG: 300, stock: 50, supplier: cost("S-MUG", 4) } },
        },
      ],
    },
    {
      ...{ handle: "sample-set", title: "Sample set", categories: ["tableware"] },
      safety: safety("SET-2026", { en: "Hot content.", fr: "Contenu chaud." }),
      variants: [
        {
          ...{ sku: "SET", title: "Set", prices: { eur: 45 } },
          components: [
            { sku: "MUG", quantity: 2 },
            { sku: "BOWL", quantity: 1 },
          ],
        },
      ],
    },
    {
      ...{ handle: "sample-bowl", title: "Sample bowl", categories: ["tableware"] },
      safety: safety("BOWL-2026", { en: "None.", fr: "Aucun." }),
      variants: [
        {
          ...{ sku: "BOWL", title: "Bowl", prices: { eur: 25 } },
          modules: { physical: { weightG: 500, stock: 20, supplier: cost("S-BOWL", 6) } },
        },
      ],
    },
  ],
};

export const ADDRESS = {
  ...{ first_name: "Sample", last_name: "Customer", address_1: "1 Secret Street" },
  ...{ postal_code: "75001", city: "Paris", country_code: "fr", phone: "+33612345678" },
};

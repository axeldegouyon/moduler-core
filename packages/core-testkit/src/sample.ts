import type { StoreSetupInput } from "@moduler/config";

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
  "shipping.price": { type: "markup", percent: 0, fixed: 1 },
  "shipping.freeOver": { eur: 100 },
  "shipping.packagingAllowanceG": 100,
  "affiliates.payouts.minimumAmount": 1,
  "affiliates.payouts.providers": ["sandbox"],
  /** High, because every request of a test comes from one address. */
  "security.requestsPerMinute": 1000,
  "subscriptions.discountPercent": 10,
  "lifecycle.couponTemplates.cartAbandoned": "COMEBACK",
  "retention.orders.automatic": true,
  "flags.affiliates": true,
  "flags.subscriptions": true,
  "flags.oneClickBuy": true,
};

/** @param identifier Of a product. @returns What the law asks to say of it. */
const safety = (identifier: string, warnings: { en: string; fr: string }) => ({
  ...{ manufacturerName: "Sample Maker", manufacturerAddress: "2 Example Road, Lyon" },
  ...{ manufacturerCountry: "fr", identifier, warnings },
});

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
      subscriptionIntervalsDays: [30, 60],
      safety: safety("MUG-2026", { en: "Hot content.", fr: "Contenu chaud." }),
      claims: [
        { locale: "en", text: "Dishwasher safe", evidence: "TEST-1" },
        { locale: "en", text: "Unbreakable" },
      ],
      variants: [
        {
          ...{ sku: "MUG", title: "Mug", weightG: 300, prices: { eur: 20 }, stock: 50 },
          tiers: [
            { from: 2, prices: { eur: 18 } },
            { from: 3, prices: { eur: 16 } },
          ],
          supplier: { sku: "S-MUG", unitCost: 4, currency: "eur" },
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
          ...{ sku: "BOWL", title: "Bowl", weightG: 500, prices: { eur: 25 }, stock: 20 },
          supplier: { sku: "S-BOWL", unitCost: 6, currency: "eur" },
        },
      ],
    },
  ],
};

export const ADDRESS = {
  ...{ first_name: "Sample", last_name: "Customer", address_1: "1 Secret Street" },
  ...{ postal_code: "75001", city: "Paris", country_code: "fr", phone: "+33612345678" },
};

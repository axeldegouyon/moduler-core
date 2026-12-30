import type { Account, Cart, Product } from "@moduler/contracts/shop";

/** A picture that needs no network. */
export const IMAGE =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8'%3E%3Cpath fill='%23ccc' d='M0 0h8v8H0z'/%3E%3C/svg%3E";

const price = { amount: 20, currency: "eur", compareAt: 25, lowestPrior: 19 };

/** A product with two sizes, one of them sold out. */
export const product: Product = {
  id: "prod_1",
  handle: "wooden-lamp",
  path: "wooden-lamp",
  paths: { en: "wooden-lamp", fr: "lampe-en-bois", "fr-BE": "lampe-en-bois" },
  title: "Wooden lamp",
  subtitle: "Warm light for small rooms",
  description: "A lamp made of oak.",
  image: IMAGE,
  images: [IMAGE, `${IMAGE}#2`],
  price,
  hasSeveralPrices: true,
  inStock: true,
  categories: [{ id: "cat_1", handle: "lamps", name: "Lamps", path: "lamps" }],
  options: [{ title: "Size", values: ["Small", "Large"] }],
  variants: [
    {
      id: "variant_small",
      sku: "LAMP-S",
      title: "Small",
      options: { Size: "Small" },
      price,
      inStock: true,
      tiers: [{ from: 3, amount: 17 }],
      components: [],
    },
    {
      id: "variant_large",
      sku: "LAMP-L",
      title: "Large",
      options: { Size: "Large" },
      price: { ...price, amount: 30, compareAt: null, lowestPrior: null },
      inStock: false,
      tiers: [],
      components: [],
    },
  ],
  attributes: {},
  safety: {
    manufacturer_name: "Oak Works",
    manufacturer_address: "1 Forest Road, Lyon",
    responsible_person_name: null,
    responsible_person_address: null,
    identifier: "LAMP",
    warnings: "Keep dry",
  },
  claims: ["Made of European oak"],
  rating: { count: 12, average: 4.6 },
  seo: null,
  extras: {},
};

/** A cart with one line. */
export const cart: Cart = {
  id: "cart_1",
  locale: "en",
  currency: "eur",
  countries: ["fr", "de"],
  email: null,
  address: null,
  items: [
    {
      id: "item_1",
      variant_id: "variant_small",
      product_id: "prod_1",
      product_path: "wooden-lamp",
      title: "Wooden lamp",
      variant_title: "Small",
      image: IMAGE,
      quantity: 2,
      unit_price: 20,
      total: 40,
      choices: {},
    },
  ],
  code: null,
  code_refusal: null,
  item_total: 40,
  discount_total: 0,
  shipping_total: 0,
  tax_total: 6.67,
  total: 40,
  shipping_option_id: null,
  free_shipping_missing: 10,
  free_shipping_from: 50,
};

/** The account of a customer who has bought once. */
export const account: Account = {
  email: "ana@example.test",
  first_name: "Ana",
  last_name: "Martin",
  orders: [
    {
      id: "order_1",
      number: 12,
      created_at: "2026-01-05T10:00:00.000Z",
      is_cancelled: false,
      total: 44.9,
      currency: "eur",
      items: [{ title: "Wooden lamp", quantity: 2, variant_id: "variant_small" }],
    },
  ],
  addresses: [
    {
      id: "addr_1",
      first_name: "Ana",
      last_name: "Martin",
      address_1: "2 Rue Haute",
      postal_code: "69001",
      city: "Lyon",
      country_code: "fr",
      is_default_shipping: true,
    },
  ],
  cards: [{ id: "pm_1", brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030 }],
};

/** A request that the browser made. */
export interface RecordedCall {
  route: string;
  query: URLSearchParams;
  body: Record<string, unknown>;
}

/**
 * Build a `fetch` that answers the store's routes.
 *
 * @param answers The answer of each `METHOD route`, or a function of the request. A number is
 * a refusal with this status.
 * @returns The function and the requests it received.
 */
export function fakeStoreApi(answers: Record<string, unknown | ((call: RecordedCall) => unknown)>) {
  const calls: RecordedCall[] = [];
  const fetch = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://localhost:3000");
    const route = `${init.method ?? "GET"} ${url.pathname.replace("/api/store/", "")}`;
    const call = {
      route,
      query: url.searchParams,
      body: init.body ? JSON.parse(init.body as string) : {},
    };
    calls.push(call);
    const known = route in answers ? answers[route] : route === "GET cart" ? NO_CART : undefined;
    const result = typeof known === "function" ? await known(call) : known;
    if (typeof result === "number")
      return Response.json({ message: "Refused" }, { status: result });
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result);
  };
  return { calls, fetch: fetch as typeof globalThis.fetch };
}

const NO_CART = { cart: null, signed_in: false };

import { type Answer, Client, type Server } from "./http.js";
import { ADDRESS } from "./sample.js";

/** What a customer puts in a cart. */
export interface Item {
  sku: string;
  quantity: number;
  /** The days between two deliveries, for a subscription. */
  interval_days?: number;
}

/** @param item What someone buys. @returns It, as the storefront sends it. */
export const choiceOf = ({ interval_days, ...item }: Omit<Item, "sku">) => ({
  ...item,
  ...(interval_days && { choices: { subscriptions: { interval_days } } }),
});

/** Who buys, and where from. */
export interface Purchase {
  country?: string;
  email?: string;
  locale?: string;
  /** How it is shipped: the standard way by default. */
  method?: string;
  code?: string;
  /** How it is paid: an order without payment by default. */
  provider?: string;
  /** The browser that they agreed to let follow. */
  subject?: string;
}

/** What the shop says of an order that was just placed. */
export interface Bought {
  id: string;
  order_number: number;
  total: number;
  status_url: string;
}

/** Buys through the public routes, as the storefront does. */
export class Shopper extends Client {
  /** @param server The store. @param variantId Finds a variant by its SKU. @param headers Sent with each request. */
  constructor(
    server: Server,
    readonly variantId: (sku: string) => Promise<string>,
    headers?: Readonly<Record<string, string>>,
  ) {
    super(server, headers);
  }

  /** @param token A session. @returns The same customer, signed in. */
  as(token: string): Shopper {
    const headers = { ...this.headers, authorization: `Bearer ${token}` };
    return new Shopper(this.server, this.variantId, headers);
  }

  /** @param items What to buy. @param about Who buys. @returns The cart, with an address. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async cart(items: readonly Item[], about: Purchase = {}): Promise<any> {
    const { country = "fr", email = "shopper@example.com", code, subject } = about;
    // As the storefront does, the language says also where the customer is.
    const { locale = `en-${country.toUpperCase()}` } = about;
    const { data } = await this.post(`/store/carts?locale=${locale}`);
    const path = `/store/carts/${data.cart.id}`;
    for (const { sku, ...item } of items) {
      const added = { ...choiceOf(item), variant_id: await this.variantId(sku) };
      expectOk(await this.post(`${path}/items`, added));
    }
    const details = {
      ...{ email, shipping_address: { ...ADDRESS, country_code: country } },
      ...(subject && { subject_id: subject }),
    };
    let answer = expectOk(await this.post(`${path}/details`, details));
    if (code) answer = expectOk(await this.post(`${path}/code`, { code }));
    return answer.data.cart ?? (await this.get(path)).data.cart;
  }

  /** @param cartId A cart. @param method How it is shipped. @returns What the store answers. */
  async ship(cartId: string, method = "STANDARD"): Promise<Answer> {
    const { data } = await this.get(`/store/carts/${cartId}/shipping`);
    const { id } = (data.options as { id: string; code: string }[]).find(
      ({ code }) => code === method,
    )!;
    return this.post(`/store/carts/${cartId}/shipping`, { option_id: id });
  }

  /** @param cartId A cart. @param provider How it is paid. @param saves Whether the card is kept. @returns What the store answers when it is completed. */
  async pay(cartId: string, provider = "system", saves = false): Promise<Answer> {
    const choice = { provider, ...(saves && { saves_card: true }) };
    expectOk(await this.post(`/store/carts/${cartId}/payment`, choice));
    return this.post(`/store/carts/${cartId}/complete`);
  }

  /** @param items What to buy. @param about Who buys. @returns The order. */
  async buy(items: readonly Item[], about: Purchase = {}): Promise<Bought> {
    const { id } = await this.cart(items, about);
    expectOk(await this.ship(id, about.method));
    const { data } = expectOk(await this.pay(id, about.provider));
    if (data.status !== "PLACED") throw new Error(`The order is ${data.status}`);
    return data.order;
  }
}

/** @param answer An answer. @returns It. @throws {Error} If it is an error: the test cannot go on. */
export function expectOk(answer: Answer): Answer {
  if (answer.status < 400) return answer;
  throw new Error(`The store answered ${answer.status}: ${JSON.stringify(answer.data)}`);
}

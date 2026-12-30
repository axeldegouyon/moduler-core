import type {
  Account,
  Address,
  Cart,
  CheckoutResult,
  OpenedPayment,
  PlacedOrder,
} from "@moduler/contracts/shop";
import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { TRAP_FIELD } from "../client/trap.js";
import { CONSENT_COOKIE, parseChoice } from "../consent/choice.js";
import { type Backend, BackendError, type BackendRequest } from "./backend.js";
import { CATALOG_TAG, PAGES_TAG, readChange, SETTINGS_TAG, tagsOf } from "./cache-tags.js";
import type { Catalog } from "./catalog.js";
import { type CookieKey, CookieJar, OWN_KEYS, type SessionKey } from "./cookies.js";
import type { EdgeCache } from "./edge-cache.js";
import type { LiveConfig } from "./live-config.js";
import type { PageWarmer } from "./page-warmer.js";
import { serverPurposesOf } from "./public-config.js";
import type { ShopModule } from "../shop.js";
import { type ForwardedRoute, FORWARDED_ROUTES, matchRoute, routesOf } from "./routes.js";

/** What the page reads when there is nothing to make an order of. */
const NOT_PAID = { status: "UNPAID", refusal: null } as const;
/** Largest body in bytes, unless the route says otherwise. */
const MAX_BODY = 100_000;
const REVALIDATE_HEADER = "x-moduler-revalidate";

type Body = Record<string, unknown>;

/** A request, once checked, with what its handler needs. */
interface Call {
  body: Body;
  query: URLSearchParams;
  params: Record<string, string>;
  locale: string;
  cookies: CookieJar;
  userAgent: string;
  backend: <T>(path: string, request?: BackendRequest) => Promise<T>;
}
type Handler = (call: Call) => Promise<unknown>;

export interface StoreApiOptions {
  config: Pick<LiveConfig, "read">;
  backend: Backend;
  catalog: Pick<Catalog, "readStock">;
  /**
   * The secret the backend sends when the catalog, a page or a setting changes, and a deployment
   * when it ends.
   */
  revalidateSecret?: string;
  /** Opens the most visited pages after a deployment. */
  warmer: Pick<PageWarmer, "run">;
  /** The modules of the store, whose routes the browser may call. */
  modules?: readonly ShopModule[];
  /** The cache in front of the store, which only some stores use. */
  edge: Pick<EdgeCache, "isUsed" | "purge">;
}

/**
 * Everything the browser asks the store. Sessions and the cart id stay in cookies that
 * scripts cannot read, and the backend is never called from the browser.
 */
export class StoreApi {
  readonly #handlers: Readonly<Record<string, Handler>>;
  readonly #forwarded: Readonly<Record<string, ForwardedRoute>>;
  /** The modules with people of their own, who sign in. */
  readonly #sessions: readonly SessionKey[];

  /** @param options The store config, the backend and the catalog. */
  constructor(private readonly options: StoreApiOptions) {
    const { modules = [] } = options;
    this.#forwarded = Object.assign({}, ...modules.map(routesOf), FORWARDED_ROUTES) as Readonly<
      Record<string, ForwardedRoute>
    >;
    this.#sessions = Object.values(this.#forwarded).flatMap(({ opens }) => opens ?? []);
    this.#handlers = {
      "GET cart": async (call) => ({
        ...(await this.readCart(call)),
        signed_in: call.cookies.get("customer") !== undefined,
        has_kept: call.cookies.get("kept") !== undefined,
      }),
      "POST cart/items": (call) => this.addItem(call),
      "POST cart/items/:id": (call) => this.changeItem(call),
      "POST cart/code": (call) => this.applyCode(call),
      "POST cart/resume": (call) => this.resumeCart(call),
      "POST cart/kept": (call) => this.takeKeptCart(call),
      "POST checkout/details": (call) => this.saveDetails(call),
      "GET checkout/shipping": (call) => this.listShipping(call),
      "POST checkout/shipping": (call) => this.chooseShipping(call),
      "POST checkout/payment": (call) => this.startPayment(call),
      "POST checkout/complete": (call) => this.complete(call),
      "GET checkout/order": (call) => this.lastOrder(call),
      "POST sign-in/confirm": (call) => this.signIn(call),
      "POST sign-out": async ({ cookies }) => {
        for (const key of [...OWN_KEYS, ...this.#sessions]) {
          cookies.set(key, null);
        }
      },
      "GET products/:id/stock": async ({ params }) => ({
        in_stock: await this.options.catalog.readStock(params.id!),
      }),
      "GET account": (call) => this.readAccount(call),
      "POST account/reorder": (call) => this.reorder(call),
      "POST events": (call) => this.recordEvent(call),
    };
  }

  /**
   * Answer a request of the browser.
   *
   * @param request The request; its address ends with one of the store's routes.
   * @returns The answer, as JSON.
   */
  readonly handle = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^.*?\/api\/store\/?/, "").replace(/\/$/, "");
    if (request.method === "POST" && path === "revalidate") return this.revalidate(request, url);
    if (request.method === "POST" && path === "prepare") return this.prepare(request);
    const { identity, locales, defaultLocale } = await this.options.config.read();
    const cookies = new CookieJar(
      request.headers.get("cookie"),
      !identity.domain.startsWith("localhost"),
    );
    const own = matchRoute(this.#handlers, request.method, path);
    const forwarded = own ? null : matchRoute(this.#forwarded, request.method, path);
    if (!own && !forwarded) return answer(404, { message: "Unknown route" });
    if (request.method !== "GET" && !isSameOrigin(request)) {
      return answer(403, { message: "Refused" });
    }
    try {
      const asked = url.searchParams.get("locale") ?? "";
      const locale = locales.includes(asked) ? asked : defaultLocale;
      url.searchParams.delete("locale");
      // The proxy in front of the store writes the visitor's address last.
      const ip = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
      const call: Call = {
        body: await readBody(request, forwarded?.route.maxBody),
        query: url.searchParams,
        params: (own ?? forwarded)!.params,
        locale,
        cookies,
        userAgent: request.headers.get("user-agent")?.slice(0, 512) ?? "",
        backend: (to, options) =>
          this.options.backend.call(to, { ...options, query: { locale, ...options?.query }, ip }),
      };
      const result = own ? await own.route(call) : await this.forward(call, forwarded!.route);
      return answer(result ? 200 : 204, result, cookies);
    } catch (error) {
      if (!(error instanceof BackendError)) {
        console.error(`${request.method} /api/store/${path} failed`, error);
        return answer(500, { message: "Unexpected error" });
      }
      return answer(error.status, { message: error.message }, cookies);
    }
  };

  /** Pass a request on to the backend, as the route describes. */
  private async forward(
    { body, query, params, cookies, backend }: Call,
    route: ForwardedRoute,
  ): Promise<unknown> {
    const { [TRAP_FIELD]: trap, ...rest } = body;
    // A robot is told that it worked, so that it does not try something else.
    if (route.form && trap) return undefined;
    const token = route.session && this.sessionOf(cookies, route.session);
    const path = route.to.replace(/:(\w+)/g, (_match, name: string) => params[name]!);
    const result = await this.withSession(cookies, route.session, () =>
      backend<unknown>(path, {
        method: route.method,
        ...(route.method === "POST" && { body: rest }),
        ...(route.method === "GET" && { query: Object.fromEntries(query) }),
        token,
      }),
    );
    if (route.opens) {
      const { token: opened, days } = result as { token: string; days: number };
      cookies.set(route.opens, opened, days);
      return { signed_in: true };
    }
    return typeof result === "object" ? result : undefined;
  }

  /** The current cart, moved to the market of the page when it was opened in another one. */
  private async readCart(call: Call): Promise<{ cart: Cart | null }> {
    const cart = await this.currentCart(call);
    if (!cart || cart.locale === call.locale) return { cart };
    return call.backend(`/store/carts/${cart.id}/locale`, { method: "POST" });
  }

  /** Add a product, creating the cart when there is none, or when it is bought alone. */
  private async addItem(call: Call): Promise<{ cart: Cart }> {
    const { variant_id, quantity, choices, buy_now } = call.body;
    const former = await this.currentCart(call);
    const { id } = (buy_now !== true && former) || (await this.createCart(call));
    const token = call.cookies.get("customer");
    const { cart } = await this.withSession(call.cookies, token ? "customer" : undefined, () =>
      call.backend<{ cart: Cart }>(`/store/carts/${id}/items`, {
        method: "POST",
        token,
        body: { variant_id, quantity, choices },
      }),
    );
    if (id !== former?.id) {
      call.cookies.set("cart", id);
      // One that already waits stays: this one was also made to buy a product alone.
      const isKept = former !== null && former.items.length > 0 && !call.cookies.get("kept");
      if (isKept) call.cookies.set("kept", former.id);
    }
    return { cart: (await this.applyWaitingCode(call, id)) ?? cart };
  }

  /** Give back the cart that "Buy now" put aside, once the customer is back in the shop. */
  private async takeKeptCart(call: Call): Promise<{ cart: Cart | null }> {
    const { cookies } = call;
    const kept = cookies.get("kept");
    if (kept && cookies.get("paying") !== cookies.get("cart")) {
      cookies.set("cart", kept);
      cookies.set("kept", null);
    }
    return this.readCart(call);
  }

  /** Change the quantity of an item; zero removes it. */
  private changeItem(call: Call): Promise<{ cart: Cart }> {
    return call.backend(`/store/carts/${this.cartId(call)}/items/${call.params.id}`, {
      method: "POST",
      body: { quantity: Number(call.body.quantity) },
    });
  }

  /** Apply a code, or remove it when it is empty; without a product yet, it waits for one. */
  private async applyCode(call: Call): Promise<{ cart: Cart | null; reason: string | null }> {
    const { code } = call.body;
    const cart = await this.currentCart(call);
    if (!cart?.items.length) {
      call.cookies.set("code", typeof code === "string" && code ? code.slice(0, 64) : null);
      return { cart, reason: null };
    }
    call.cookies.set("code", null);
    return this.sendCode(call, cart.id, code);
  }

  /** Apply the code that waited for a first product; one that does not suit it keeps waiting. */
  private async applyWaitingCode(call: Call, cartId: string): Promise<Cart | null> {
    const code = call.cookies.get("code");
    if (!code) return null;
    const answer = await this.sendCode(call, cartId, code).catch(() => null);
    if (answer && answer.reason !== "NOT_APPLICABLE") call.cookies.set("code", null);
    return answer && answer.cart;
  }

  /** @returns The cart, and why the backend refuses the code; null when it applies. */
  private sendCode(
    { backend }: Call,
    cartId: string,
    code: unknown,
  ): Promise<{ cart: Cart; reason: string | null }> {
    return backend(`/store/carts/${cartId}/code`, { method: "POST", body: { code } });
  }

  /** Open the cart of a reminder email. */
  private async resumeCart(call: Call): Promise<{ cart: Cart | null }> {
    const { cart_id } = await call.backend<{ cart_id: string }>("/store/cart-resume", {
      method: "POST",
      body: { token: call.body.token },
    });
    call.cookies.set("cart", cart_id);
    return this.readCart(call);
  }

  /** Save who orders and where the parcel goes. */
  private async saveDetails(call: Call): Promise<{ cart: Cart }> {
    const { email, address } = call.body as { email: string; address: Address };
    const choice = await this.choiceOf(call.cookies);
    return call.backend(`/store/carts/${this.cartId(call)}/details`, {
      method: "POST",
      token: call.cookies.get("customer"),
      body: {
        email,
        shipping_address: address,
        ...(choice && { subject_id: choice.subjectId }),
        // Meta needs the browser of a purchase; it is kept only with marketing consent.
        user_agent: choice?.marketing ? call.userAgent : null,
      },
    });
  }

  /** List the ways to ship the cart. */
  private listShipping(call: Call): Promise<unknown> {
    return call.backend(`/store/carts/${this.cartId(call)}/shipping`);
  }

  /** Choose how the cart is shipped. */
  private chooseShipping(call: Call): Promise<{ cart: Cart }> {
    return call.backend(`/store/carts/${this.cartId(call)}/shipping`, {
      method: "POST",
      body: { option_id: call.body.option_id },
    });
  }

  /** Open a payment with a provider, for the total that the page shows. */
  private async startPayment(call: Call): Promise<OpenedPayment> {
    const { provider, saves_card, total } = call.body;
    const id = this.cartId(call);
    const opened = await call.backend<OpenedPayment>(`/store/carts/${id}/payment`, {
      method: "POST",
      body: {
        provider,
        // Only a signed-in customer has somewhere to keep a card.
        saves_card: saves_card === true && call.cookies.get("customer") !== undefined,
        total,
      },
    });
    call.cookies.set("paying", id);
    return opened;
  }

  /**
   * Turn the paid cart into an order. Asking again gives the same order. While the bank examines
   * the payment the cart stays: the customer pays in another way if it refuses.
   */
  private async complete(call: Call): Promise<CheckoutResult & { first: boolean }> {
    const id = call.cookies.get("cart");
    if (!id) {
      const { order } = await this.lastOrder(call);
      return { ...(order ? { status: "PLACED", order } : NOT_PAID), first: false };
    }
    const result = await call.backend<CheckoutResult>(`/store/carts/${id}/complete`, {
      method: "POST",
    });
    if (result.status !== "UNPAID") call.cookies.set("order", id);
    if (result.status !== "PENDING") call.cookies.set("paying", null);
    if (result.status === "PLACED") {
      call.cookies.set("cart", call.cookies.get("kept") ?? null);
      call.cookies.set("kept", null);
    }
    return { ...result, first: result.status === "PLACED" };
  }

  /** The order just placed from this browser, or whether the bank still examines its payment. */
  private async lastOrder({
    cookies,
    backend,
  }: Call): Promise<{ order: PlacedOrder | null; is_pending: boolean }> {
    const id = cookies.get("order");
    if (!id) return { order: null, is_pending: false };
    const { order } = await backend<{ order: PlacedOrder | null }>(`/store/carts/${id}/order`);
    return { order, is_pending: order === null };
  }

  /** Open the session of a customer from the link of an email. */
  private async signIn(call: Call): Promise<unknown> {
    const { token, days } = await call.backend<{ token: string; days: number }>(
      "/store/sign-in/confirm",
      { method: "POST", body: { token: call.body.token } },
    );
    call.cookies.set("customer", token, days);
    const cartId = call.cookies.get("cart");
    if (cartId) {
      // The cart keeps its content; a cart that is gone must not stop the sign-in.
      await call
        .backend(`/store/carts/${cartId}/details`, { method: "POST", token, body: {} })
        .catch(() => call.cookies.set("cart", null));
    }
    return { signed_in: true };
  }

  /** Everything the account page shows. */
  private async readAccount(call: Call): Promise<{ account: Account | null }> {
    const token = call.cookies.get("customer");
    if (!token) return { account: null };
    try {
      return await call.backend("/store/account", { token });
    } catch (error) {
      if (!(error instanceof BackendError) || error.status !== 401) throw error;
      call.cookies.set("customer", null);
      return { account: null };
    }
  }

  /** Put the products of a past order in the cart. */
  private async reorder(call: Call): Promise<unknown> {
    const { account } = await this.readAccount(call);
    const order = account?.orders.find((candidate) => candidate.id === call.body.order_id);
    if (!order) throw new BackendError(404, "Unknown order");
    let cart = (await this.currentCart(call)) ?? (await this.createCart(call));
    call.cookies.set("cart", cart.id);
    let missing = 0;
    for (const { variant_id, quantity } of order.items) {
      try {
        if (!variant_id) throw new BackendError(404, "No longer sold");
        ({ cart } = await call.backend<{ cart: Cart }>(`/store/carts/${cart.id}/items`, {
          method: "POST",
          body: { variant_id, quantity },
        }));
      } catch {
        // What is no longer sold or in stock must not stop the rest.
        missing += 1;
      }
    }
    return { cart, missing };
  }

  /** Record a browsing event, only if the visitor accepted a tool that uses it. */
  private async recordEvent({ body, cookies, backend, userAgent }: Call): Promise<unknown> {
    const choice = await this.choiceOf(cookies);
    const isUsed = serverPurposesOf(await this.options.config.read()).some(
      (purpose) => choice?.[purpose],
    );
    if (!choice || !isUsed) return undefined;
    await backend("/store/events", {
      method: "POST",
      body: {
        event_id: body.event_id,
        name: body.name,
        properties: body.properties,
        subject_id: choice.subjectId,
        ...(choice.marketing && { user_agent: userAgent }),
      },
    });
    return undefined;
  }

  /** Expire what shows the catalog, the pages of the admin or the settings, at the request of the backend. */
  private async revalidate(request: Request, url: URL): Promise<Response> {
    if (!this.isTrusted(request)) return answer(401, { message: "Refused" });
    const { edge } = this.options;
    const what = url.searchParams.get("what");
    // Without the details, everything is refreshed: it is never wrong, only slower.
    const change =
      what === "catalog" ? readChange(await readBody(request).catch(() => ({}))) : null;
    if (what === "pages") {
      // A page can be a legal text, and its author opens it as soon as it is saved.
      revalidateTag(PAGES_TAG, { expire: 0 });
    } else if (what === "settings") {
      // A setting is a promise to the customer, or a feature that stops: nobody may read the old
      // one again. What the backend says about a product also depends on it.
      for (const tag of [SETTINGS_TAG, CATALOG_TAG]) revalidateTag(tag, { expire: 0 });
    } else {
      // The catalog is refreshed behind the next visit. A cache in front of the store would keep
      // what this visit gets, so there it must be the new page.
      const profile = (await edge.isUsed()) ? { expire: 0 } : "max";
      for (const tag of change ? tagsOf(change) : [CATALOG_TAG]) revalidateTag(tag, profile);
    }
    // Next expires the pages at the end of the request: before, the CDN could take an old one.
    after(() => edge.purge(change ?? undefined));
    return answer(204);
  }

  /** Get the pages ready at the end of a deployment, whose containers start with an empty cache. */
  private async prepare(request: Request): Promise<Response> {
    if (!this.isTrusted(request)) return answer(401, { message: "Refused" });
    const { edge, warmer } = this.options;
    // Without waiting for the pages: the former ones load scripts that the new version no longer
    // has. It reports its own failures.
    void edge.purge();
    try {
      return answer(200, await warmer.run());
    } catch (error) {
      if (error instanceof BackendError) return answer(error.status, { message: error.message });
      throw error;
    }
  }

  /** @param request A request. @returns Whether it holds the secret of the store. */
  private isTrusted(request: Request): boolean {
    const expected = Buffer.from(this.options.revalidateSecret ?? "");
    const given = Buffer.from(request.headers.get(REVALIDATE_HEADER) ?? "");
    return (
      expected.length > 0 && expected.length === given.length && timingSafeEqual(expected, given)
    );
  }

  /** @returns The visitor's privacy choice, if they made one. */
  private async choiceOf(cookies: CookieJar) {
    const { consent } = await this.options.config.read();
    return parseChoice(cookies.read(CONSENT_COOKIE), consent.validDays);
  }

  /** @returns The id of the current cart. @throws {BackendError} If there is none. */
  private cartId({ cookies }: Call): string {
    const id = cookies.get("cart");
    if (!id) throw new BackendError(404, "No cart");
    return id;
  }

  /** @returns The open cart of this browser, or null. */
  private async currentCart({ backend, cookies }: Call): Promise<Cart | null> {
    const id = cookies.get("cart");
    if (!id) return null;
    try {
      return (await backend<{ cart: Cart }>(`/store/carts/${id}`)).cart;
    } catch (error) {
      // It is gone, or it is an order now.
      if (!(error instanceof BackendError) || ![404, 409].includes(error.status)) throw error;
      cookies.set("cart", null);
      return null;
    }
  }

  /** Create a cart in the market of the page. The caller says when it is the one of the visitor. */
  private async createCart(call: Call): Promise<Cart> {
    const choice = await this.choiceOf(call.cookies);
    const { cart } = await call.backend<{ cart: Cart }>("/store/carts", {
      method: "POST",
      token: call.cookies.get("customer"),
      body: { ...(choice && { subject_id: choice.subjectId }) },
    });
    return cart;
  }

  /** @returns The session's token. @throws {BackendError} If nobody is signed in. */
  private sessionOf(cookies: CookieJar, key: CookieKey): string {
    const token = cookies.get(key);
    if (!token) throw new BackendError(401, "Sign in first");
    return token;
  }

  /** Forget a session that the backend no longer accepts. */
  private async withSession<T>(
    cookies: CookieJar,
    key: CookieKey | undefined,
    action: () => Promise<T>,
  ): Promise<T> {
    try {
      return await action();
    } catch (error) {
      if (key && error instanceof BackendError && error.status === 401) cookies.set(key, null);
      throw error;
    }
  }
}

/** @param request A request that changes something. @returns Whether it comes from the store's pages. */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin) return URL.canParse(origin) && new URL(origin).host === host;
  return request.headers.get("sec-fetch-site") !== "cross-site";
}

/**
 * Read the JSON body of a request.
 *
 * @param request The request.
 * @param limit The largest size accepted, in bytes.
 * @returns The body, empty when there is none.
 * @throws {BackendError} If it is too large or not a JSON object.
 */
async function readBody(request: Request, limit = MAX_BODY): Promise<Body> {
  if (request.method !== "POST" || !request.body) return {};
  const tooLarge = new BackendError(413, "Too large");
  if (Number(request.headers.get("content-length") ?? 0) > limit) throw tooLarge;
  const parts: Uint8Array[] = [];
  let size = 0;
  // The header may be missing or wrong, so what arrives is counted too.
  for await (const part of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.byteLength;
    if (size > limit) throw tooLarge;
    parts.push(part);
  }
  const text = Buffer.concat(parts).toString("utf8");
  if (!text) return {};
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Body;
  } catch {
    // Refused below, like any other body that is not an object.
  }
  throw new BackendError(400, "Invalid request");
}

/** @param status The status. @param body The answer. @param cookies The cookies to set. @returns The response. */
function answer(status: number, body?: unknown, cookies?: CookieJar): Response {
  const headers = new Headers({ "cache-control": "private, no-store" });
  cookies?.writeTo(headers);
  if (status === 204) return new Response(null, { status, headers });
  headers.set("content-type", "application/json");
  return new Response(JSON.stringify(body), { status, headers });
}

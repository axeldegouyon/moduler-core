// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { liveConfig } from "../testing/fixtures.js";
import { StoreApi } from "./api.js";
import { type Backend, BackendError, type BackendRequest } from "./backend.js";

const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidateTag }));
/** Runs at once what Next would run after the answer. */
vi.mock("next/server", () => ({ after: (task: () => unknown) => task() }));

const CART = { id: "cart_1", locale: "en", items: [{ id: "item_1" }], total: 20 };
const CHOICE = {
  subjectId: "b7f3c9c0-8f0e-4b57-9a56-0d8f2f3a1c11",
  analytics: false,
  marketing: true,
  policyVersion: "1",
  at: Date.now(),
};

type Answer = unknown | ((request: BackendRequest) => unknown);

let answers: Record<string, Answer>;
let calls: { route: string; request: BackendRequest }[];

const backend = {
  call: async (path: string, request: BackendRequest = {}) => {
    const route = `${request.method ?? "GET"} ${path}`;
    calls.push({ route, request });
    const answer = answers[route];
    const result = typeof answer === "function" ? answer(request) : answer;
    if (result instanceof Error) throw result;
    return result;
  },
} as Backend;
const api = new StoreApi({
  config: liveConfig(),
  backend,
  catalog: {
    readStock: async (id) => {
      if (id === "prod_draft") throw new BackendError(404, "Unknown product");
      return { variant_1: id === "prod_1" };
    },
  },
  edge: { isUsed: async () => false, purge: async () => undefined },
  warmer: { run: async () => ({ opened: 3, failed: 1, skipped: 0 }) },
  revalidateSecret: "a-secret",
  modules: [
    {
      folder: "gifts",
      entry: {
        routes: {
          "POST /": { maxBody: 1_000_000 },
          "POST /sign-in/confirm": { isSignIn: true },
          "GET /me": { session: "own" },
        },
      },
    },
  ],
});

/** Send a request as the browser does. */
function send(
  route: string,
  options: { body?: unknown; cookies?: Record<string, string>; headers?: HeadersInit } = {},
) {
  const [method, path] = route.split(" ") as [string, string];
  const { body, cookies = {}, headers } = options;
  return api.handle(
    new Request(`http://localhost:3000/api/store/${path}`, {
      method,
      headers: {
        host: "localhost:3000",
        origin: "http://localhost:3000",
        "user-agent": "Browser",
        "x-forwarded-for": "6.6.6.6, 1.2.3.4",
        cookie: Object.entries(cookies)
          .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
          .join("; "),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}
const routes = () => calls.map((call) => call.route);
const sent = (route: string) => calls.find((call) => call.route === route)?.request.body;

beforeEach(() => {
  calls = [];
  answers = {
    "GET /store/carts/cart_1": { cart: CART },
    "POST /store/carts": { cart: CART },
    "POST /store/carts/cart_1/items": { cart: CART },
    "GET /store/carts/cart_1/order": { order: { id: "order_1" } },
  };
});

describe("the door", () => {
  it("refuses routes that are not listed", async () => {
    expect((await send("GET products")).status).toBe(404);
    expect((await send("GET ../admin/orders")).status).toBe(404);
    expect(calls).toEqual([]);
  });

  it("refuses changes that come from another site", async () => {
    const attack = { origin: "https://evil.test" };
    expect((await send("POST sign-out", { headers: attack })).status).toBe(403);
    expect((await send("POST sign-out", { headers: { origin: "null" } })).status).toBe(403);
    expect(
      (await send("POST sign-out", { headers: { origin: "", "sec-fetch-site": "cross-site" } }))
        .status,
    ).toBe(403);
  });

  it("refuses a body that is not an object", async () => {
    expect((await send("POST cart/items", { body: "[1]" })).status).toBe(400);
    expect((await send("POST cart/items", { body: "{" })).status).toBe(400);
  });

  it("refuses a body that is too large, whatever its size is said to be", async () => {
    const body = { text: "x".repeat(200_000) };
    expect((await send("POST contacts", { body })).status).toBe(413);
    expect(calls).toEqual([]);
    // The route of a module can carry pictures.
    expect((await send("POST gifts", { body })).status).toBe(204);
  });

  it("hides internal errors", async () => {
    answers["GET /store/carts/cart_1"] = new Error("password=1234");
    const response = await send("GET cart", { cookies: { moduler_cart: "cart_1" } });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("1234");
  });

  it("gives the backend the address the proxy saw, not the one the visitor claims", async () => {
    await send("POST consent", { body: {} });
    expect(calls[0]!.request.ip).toBe("1.2.3.4");
  });

  it("answers a robot that fills the hidden field without telling the backend", async () => {
    const response = await send("POST contacts", { body: { email: "a@b.c", website: "x" } });
    expect(response.status).toBe(204);
    expect(calls).toEqual([]);
  });

  it("asks for a session where one is needed, and forgets one that ended", async () => {
    expect((await send("DELETE cards/pm_1")).status).toBe(401);
    expect(calls).toEqual([]);
    answers["DELETE /store/cards/pm_1"] = new BackendError(401, "Unauthorized");
    const response = await send("DELETE cards/pm_1", { cookies: { moduler_customer: "old" } });
    expect(response.status).toBe(401);
    expect(response.headers.getSetCookie()[0]).toMatch(/^moduler_customer=; .*Max-Age=0/);
  });
});

describe("the cart", () => {
  it("is empty for a new visitor", async () => {
    expect(await (await send("GET cart")).json()).toEqual({
      ...{ cart: null, signed_in: false, has_kept: false },
    });
  });

  it("is created with the first product, in the language of the page", async () => {
    const response = await send("POST cart/items?locale=fr-BE", {
      body: { variant_id: "variant_1", quantity: 2 },
    });
    expect(await response.json()).toEqual({ cart: CART });
    expect(routes()).toEqual(["POST /store/carts", "POST /store/carts/cart_1/items"]);
    expect(calls[0]!.request.query).toEqual({ locale: "fr-BE" });
    expect(sent("POST /store/carts/cart_1/items")).toEqual({
      variant_id: "variant_1",
      quantity: 2,
    });
    expect(response.headers.getSetCookie()[0]).toMatch(/^moduler_cart=cart_1; .*HttpOnly/);
  });

  it("follows the visitor to another market", async () => {
    const cookies = { moduler_cart: "cart_1" };
    answers["POST /store/carts/cart_1/locale"] = { cart: { ...CART, locale: "fr" } };
    const moved = await send("GET cart?locale=fr", { cookies });
    expect(await moved.json()).toMatchObject({ cart: { locale: "fr" } });
    expect(calls.at(-1)!.request.query).toEqual({ locale: "fr" });
    calls = [];
    await send("GET cart?locale=en", { cookies });
    expect(routes()).toEqual(["GET /store/carts/cart_1"]);
  });

  it.each([404, 409])("is forgotten once the backend answers %i", async (status) => {
    answers["GET /store/carts/cart_1"] = new BackendError(status, "This cart is an order");
    const response = await send("GET cart", { cookies: { moduler_cart: "cart_1" } });
    expect(await response.json()).toMatchObject({ cart: null });
    expect(response.headers.getSetCookie()[0]).toContain("Max-Age=0");
  });

  it("stays while the backend does not answer", async () => {
    answers["GET /store/carts/cart_1"] = new BackendError(503, "Down");
    const response = await send("GET cart", { cookies: { moduler_cart: "cart_1" } });
    expect([response.status, response.headers.getSetCookie()]).toEqual([503, []]);
  });

  it("keeps what is chosen for the modules, and forgets a session that ended", async () => {
    const body = { variant_id: "variant_1", quantity: 1, choices: { gifts: { name: "Ana" } } };
    await send("POST cart/items", { body, cookies: { moduler_customer: "token" } });
    expect(calls.at(-1)!.request).toMatchObject({ token: "token", body });
    answers["POST /store/carts/cart_1/items"] = new BackendError(401, "Sign in first");
    const refused = await send("POST cart/items", { body, cookies: { moduler_customer: "old" } });
    expect(refused.status).toBe(401);
    expect(refused.headers.getSetCookie().join()).toContain("moduler_customer=;");
  });

  /** What a request leaves in the cookies, by name. */
  const kept = (response: Response) =>
    Object.fromEntries(
      response.headers
        .getSetCookie()
        .map((line) => line.split(";")[0]!.split("=") as [string, string]),
    );
  const FULL = { ...CART, items: [{ id: "item_9" }] };

  it("buys a product alone, and gives the former cart back once the customer returns", async () => {
    answers["GET /store/carts/cart_0"] = { cart: { ...FULL, id: "cart_0" } };
    const body = { variant_id: "variant_1", quantity: 1, buy_now: true };
    const bought = await send("POST cart/items", { body, cookies: { moduler_cart: "cart_0" } });
    expect(kept(bought)).toEqual({ moduler_cart: "cart_1", moduler_kept_cart: "cart_0" });
    expect(sent("POST /store/carts/cart_1/items")).not.toHaveProperty("buy_now");
    const cookies = { moduler_cart: "cart_1", moduler_kept_cart: "cart_0" };
    expect(await (await send("GET cart", { cookies })).json()).toMatchObject({ has_kept: true });
    const back = await send("POST cart/kept", { cookies });
    expect(kept(back)).toEqual({ moduler_cart: "cart_0", moduler_kept_cart: "" });
    expect(await back.json()).toMatchObject({ cart: { id: "cart_0" } });
  });

  it("keeps the former cart when the product cannot be bought", async () => {
    answers["GET /store/carts/cart_0"] = { cart: { ...FULL, id: "cart_0" } };
    answers["POST /store/carts/cart_1/items"] = new BackendError(409, "Not enough stock");
    const body = { variant_id: "variant_1", quantity: 1, buy_now: true };
    const refused = await send("POST cart/items", { body, cookies: { moduler_cart: "cart_0" } });
    expect([refused.status, kept(refused)]).toEqual([409, {}]);
  });

  it("does not take a cart away while it is being paid, and gives the former one after", async () => {
    answers["POST /store/carts/cart_1/payment"] = { provider: "bank", next: null };
    answers["POST /store/carts/cart_1/complete"] = { status: "PLACED", order: { id: "order_1" } };
    const cookies = { moduler_cart: "cart_1", moduler_kept_cart: "cart_0" };
    const paid = await send("POST checkout/payment", { body: { provider: "bank" }, cookies });
    expect(kept(paid)).toEqual({ moduler_paying_cart: "cart_1" });
    const paying = { ...cookies, moduler_paying_cart: "cart_1" };
    expect(kept(await send("POST cart/kept", { cookies: paying }))).toEqual({});
    expect(kept(await send("POST checkout/complete", { cookies: paying }))).toEqual({
      ...{ moduler_order: "cart_1", moduler_cart: "cart_0" },
      ...{ moduler_kept_cart: "", moduler_paying_cart: "" },
    });
  });

  it("removes an item at zero", async () => {
    await send("POST cart/items/item_1", {
      body: { quantity: 0 },
      cookies: { moduler_cart: "cart_1" },
    });
    expect(sent("POST /store/carts/cart_1/items/item_1")).toEqual({ quantity: 0 });
  });
});

describe("the checkout", () => {
  const cookies = { moduler_cart: "cart_1" };

  it("keeps the browser's name only with marketing consent", async () => {
    const body = { email: "a@b.c", address: { city: "Lyon" } };
    await send("POST checkout/details", { body, cookies });
    const DETAILS = "POST /store/carts/cart_1/details";
    const details = { email: "a@b.c", shipping_address: { city: "Lyon" } };
    expect(sent(DETAILS)).toEqual({ ...details, user_agent: null });
    calls = [];
    await send("POST checkout/details", {
      body,
      cookies: { ...cookies, moduler_consent: JSON.stringify(CHOICE) },
    });
    expect(sent(DETAILS)).toEqual({
      ...details,
      subject_id: CHOICE.subjectId,
      user_agent: "Browser",
    });
  });

  it("keeps a card only for a customer, who has somewhere to keep it", async () => {
    const opened = { provider: "bank", amount: 20, currency: "eur", next: null };
    answers["POST /store/carts/cart_1/payment"] = opened;
    const body = { provider: "bank", saves_card: true, total: 20 };
    const response = await send("POST checkout/payment", { cookies, body });
    expect(await response.json()).toEqual(opened);
    expect(calls.at(-1)!.request.body).toEqual({ ...body, saves_card: false });
    await send("POST checkout/payment", { cookies: { ...cookies, moduler_customer: "me" }, body });
    expect(calls.at(-1)!.request.body).toEqual(body);
  });

  const COMPLETE = "POST /store/carts/cart_1/complete";
  const order = { id: "order_1" };

  it("reports a purchase once, even when the page asks again", async () => {
    answers[COMPLETE] = { status: "PLACED", order };
    const first = await send("POST checkout/complete", { cookies });
    expect(await first.json()).toEqual({ status: "PLACED", order, first: true });
    const again = await send("POST checkout/complete", { cookies: { moduler_order: "cart_1" } });
    expect(await again.json()).toEqual({ status: "PLACED", order, first: false });
    const never = await send("POST checkout/complete");
    expect(await never.json()).toEqual({ status: "UNPAID", refusal: null, first: false });
  });

  it("keeps the cart when the payment is refused", async () => {
    answers[COMPLETE] = { status: "UNPAID", refusal: "declined" };
    const response = await send("POST checkout/complete", { cookies });
    expect(await response.json()).toMatchObject({ status: "UNPAID", refusal: "declined" });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("follows a payment that the bank still examines, and keeps the cart", async () => {
    answers[COMPLETE] = { status: "PENDING" };
    const response = await send("POST checkout/complete", { cookies });
    expect(await response.json()).toEqual({ status: "PENDING", first: false });
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringMatching(/^moduler_order=cart_1; /),
    ]);
    const last = () => send("GET checkout/order", { cookies: { moduler_order: "cart_1" } });
    answers["GET /store/carts/cart_1/order"] = { order: null };
    expect(await (await last()).json()).toEqual({ order: null, is_pending: true });
    answers["GET /store/carts/cart_1/order"] = { order };
    expect(await (await last()).json()).toEqual({ order, is_pending: false });
  });
});

describe("sessions", () => {
  it("keeps the token out of the answer and gives the cart to the customer", async () => {
    answers["POST /store/sign-in/confirm"] = { token: "jwt" };
    const response = await send("POST sign-in/confirm", {
      body: { token: "link" },
      cookies: { moduler_cart: "cart_1" },
    });
    expect(await response.text()).not.toContain("jwt");
    expect(response.headers.getSetCookie()[0]).toMatch(/^moduler_customer=jwt; .*HttpOnly/);
    expect(calls.at(-1)).toMatchObject({
      route: "POST /store/carts/cart_1/details",
      request: { token: "jwt", body: {} },
    });
  });

  it("signs out of everything", async () => {
    const known = [
      "customer",
      "cart",
      "kept_cart",
      "paying_cart",
      "order",
      "code",
      "session_gifts",
    ];
    const cookies = Object.fromEntries(known.map((name) => [`moduler_${name}`, "value"]));
    const response = await send("POST sign-out", { cookies });
    const left = response.headers.getSetCookie();
    expect(left.every((line) => line.includes("Max-Age=0"))).toBe(true);
    expect(left).toHaveLength(known.length);
  });

  it("answers no account when the session ended", async () => {
    answers["GET /store/account"] = new BackendError(401, "Unauthorized");
    const response = await send("GET account", { cookies: { moduler_customer: "old" } });
    expect(await response.json()).toEqual({ account: null });
  });
});

describe("events", () => {
  it("records browsing only with marketing consent", async () => {
    const body = { event_id: "e", name: "product.viewed", properties: { product_id: "p" } };
    await send("POST events", { body });
    expect(calls).toEqual([]);
    await send("POST events", {
      body: { ...body, subject_id: "forged" },
      cookies: { moduler_consent: JSON.stringify(CHOICE) },
    });
    expect(sent("POST /store/events")).toEqual({
      ...body,
      subject_id: CHOICE.subjectId,
      user_agent: "Browser",
    });
  });
});

describe("revalidation", () => {
  it("needs the secret", async () => {
    const attempt = (secret?: string, query = "") =>
      send(`POST revalidate${query}`, {
        headers: { origin: "", ...(secret && { "x-moduler-revalidate": secret }) },
      });
    expect((await attempt()).status).toBe(401);
    expect((await attempt("a-guess!")).status).toBe(401);
    expect(revalidateTag).not.toHaveBeenCalled();
    expect((await attempt("a-secret")).status).toBe(204);
    expect(revalidateTag).toHaveBeenLastCalledWith("catalog", "max");
    expect((await attempt("a-secret", "?what=pages")).status).toBe(204);
    expect(revalidateTag).toHaveBeenLastCalledWith("pages", { expire: 0 });
    expect((await attempt("a-secret", "?what=settings")).status).toBe(204);
    expect(revalidateTag).toHaveBeenCalledWith("settings", { expire: 0 });
    expect(revalidateTag).toHaveBeenLastCalledWith("catalog", { expire: 0 });
  });
});

describe("a change of some products", () => {
  const SECRET = { origin: "", "x-moduler-revalidate": "a-secret" };
  const CHANGE = {
    products: [{ id: "prod_1", handle: "lamp", paths: [{ locale: "fr", path: "lampe" }] }],
    categories: [{ id: "cat_1", paths: [{ locale: "fr", path: "lampes" }] }],
  };
  const expired = () => revalidateTag.mock.calls.map(([tag]) => tag as string);
  beforeEach(() => revalidateTag.mockClear());

  it("refreshes their pages, the lists, and the suggestions of their categories", async () => {
    await send("POST revalidate?what=catalog", { headers: SECRET, body: CHANGE });
    expect(expired()).toEqual([
      "catalog:lists",
      "product:prod_1",
      "product:lamp",
      "product:lampe",
      "category:cat_1",
    ]);
    expect(revalidateTag).toHaveBeenLastCalledWith("category:cat_1", "max");
  });

  it.each([
    ["nothing", undefined],
    ["no product", { products: [], categories: [] }],
    ["a product without its paths", { products: [{ id: "a", handle: "a" }], categories: [] }],
    ["something else", { products: "prod_1", categories: ["cat_1"] }],
    ["what is not JSON", "{"],
  ])("refreshes the whole catalog when the backend names %s", async (_name, body) => {
    const answer = await send("POST revalidate?what=catalog", { headers: SECRET, body });
    expect(answer.status).toBe(204);
    expect(expired()).toEqual(["catalog"]);
  });

  it("empties the cache in front of the store, once no visit can bring an old page back", async () => {
    const purge = vi.fn(async () => undefined);
    const behindCdn = new StoreApi({
      ...api["options"],
      edge: { isUsed: async () => true, purge },
    });
    const post = (route: string, body?: object) =>
      behindCdn.handle(
        new Request(`http://localhost:3000/api/store/${route}`, {
          method: "POST",
          headers: SECRET,
          body: body && JSON.stringify(body),
        }),
      );
    await post("revalidate?what=catalog", CHANGE);
    expect(revalidateTag).toHaveBeenLastCalledWith("category:cat_1", { expire: 0 });
    expect(purge).toHaveBeenLastCalledWith(CHANGE);
    await post("revalidate?what=settings");
    expect(purge).toHaveBeenLastCalledWith(undefined);
    await post("prepare");
    expect(purge).toHaveBeenLastCalledWith();
    expect(purge).toHaveBeenCalledTimes(3);
  });
});

describe("the end of a deployment", () => {
  it("prepares the pages, only with the secret", async () => {
    expect((await send("POST prepare")).status).toBe(401);
    const answer = await send("POST prepare", { headers: { "x-moduler-revalidate": "a-secret" } });
    expect(await answer.json()).toEqual({ opened: 3, failed: 1, skipped: 0 });
  });
});

describe("the stock of now", () => {
  it("is never kept, and is unknown for a product that is not for sale", async () => {
    const answer = await send("GET products/prod_1/stock");
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
    expect(await answer.json()).toEqual({ in_stock: { variant_1: true } });
    expect((await send("GET products/prod_draft/stock")).status).toBe(404);
  });
});

describe("a code", () => {
  const cookies = { moduler_cart: "cart_1" };
  const item = { variant_id: "variant_1", quantity: 1 };
  const CODE = "POST /store/carts/cart_1/code";
  const priced = { ...CART, total: 18 };
  beforeEach(() => {
    answers[CODE] = { cart: priced, reason: null };
  });

  it("waits for a first product, then applies and is forgotten", async () => {
    const asked = await send("POST cart/code", { body: { code: "ANNA" } });
    expect(await asked.json()).toEqual({ cart: null, reason: null });
    expect(asked.headers.get("set-cookie")).toMatch(/moduler_code=ANNA;.*HttpOnly/);
    expect(calls).toEqual([]);
    const added = await send("POST cart/items", {
      body: item,
      cookies: { ...cookies, moduler_code: "ANNA" },
    });
    expect(sent(CODE)).toEqual({ code: "ANNA" });
    expect(await added.json()).toEqual({ cart: priced });
    expect(added.headers.get("set-cookie")).toContain("moduler_code=; Path=/; Max-Age=0");
  });

  it("never stops a product from being added, and waits for one that suits it", async () => {
    const waiting = { body: item, cookies: { ...cookies, moduler_code: "ANNA" } };
    answers[CODE] = { cart: CART, reason: "NOT_APPLICABLE" };
    expect((await send("POST cart/items", waiting)).headers.get("set-cookie")).toBeNull();
    answers[CODE] = new BackendError(500, "Down");
    expect((await send("POST cart/items", waiting)).status).toBe(200);
  });
});

describe("the people of a module", () => {
  it("sign in with a token that no script can read, for as long as the module says", async () => {
    answers["POST /store/gifts/sign-in/confirm"] = { token: "secret", days: 3 };
    const response = await send("POST gifts/sign-in/confirm", { body: { token: "link" } });
    expect(await response.json()).toEqual({ signed_in: true });
    expect(response.headers.getSetCookie().join()).toMatch(
      /^moduler_session_gifts=secret; Path=\/; Max-Age=259200; HttpOnly/,
    );
  });

  it("are signed out with the customer, and refused without a session", async () => {
    expect((await send("GET gifts/me")).status).toBe(401);
    expect(calls).toEqual([]);
    await send("GET gifts/me", { cookies: { moduler_session_gifts: "secret" } });
    expect(calls).toMatchObject([{ route: "GET /store/gifts/me", request: { token: "secret" } }]);
    const response = await send("POST sign-out", { cookies: { moduler_session_gifts: "secret" } });
    expect(response.headers.getSetCookie().join()).toContain("moduler_session_gifts=;");
  });
});

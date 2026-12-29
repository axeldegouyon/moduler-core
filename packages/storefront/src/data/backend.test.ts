import { afterEach, describe, expect, it, vi } from "vitest";
import { Backend } from "./backend.js";

const backend = () => new Backend({ url: "http://backend.test" });
const answerWith = (response: Response) => {
  const fetch = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(response));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

describe("Backend", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns the JSON of an answer, and null when it is empty", async () => {
    const fetch = answerWith(Response.json({ id: "cart_1" }));
    expect(await backend().call("/store/carts/cart_1")).toEqual({ id: "cart_1" });
    expect(fetch.mock.calls[0]).toMatchObject([
      "http://backend.test/store/carts/cart_1",
      { method: "GET", cache: "no-store" },
    ]);
    for (const empty of [new Response(null, { status: 204 }), new Response("Accepted")]) {
      answerWith(empty);
      expect(await backend().call("/store/sign-in", { method: "POST" })).toBeNull();
    }
  });

  it("writes the parameters, without those that nobody gave", async () => {
    const fetch = answerWith(Response.json({}));
    const query = { locale: "fr", ids: ["a", "b"], category: undefined };
    await backend().call("/store/products", { query, cacheTags: ["catalog"] });
    expect(fetch.mock.calls[0]).toMatchObject([
      "http://backend.test/store/products?locale=fr&ids=a%2Cb",
      { next: { tags: ["catalog"], revalidate: 300 } },
    ]);
  });

  it("passes on a refusal, and hides the details of a failure", async () => {
    answerWith(Response.json({ message: "Unknown cart" }, { status: 404 }));
    await expect(backend().call("/store/carts/x")).rejects.toMatchObject({
      status: 404,
      message: "Unknown cart",
    });
    answerWith(Response.json({ message: "password=secret" }, { status: 500 }));
    await expect(backend().call("/store/carts/x")).rejects.toMatchObject({
      status: 503,
      message: "The store does not answer",
    });
  });

  it("gives the last answer with a tag while the backend does not answer", async () => {
    const client = backend();
    const settings = () => client.call("/store/settings", { cacheTags: ["settings"] });
    answerWith(Response.json({ message: "Down" }, { status: 502 }));
    await expect(settings()).rejects.toMatchObject({ status: 503 });
    answerWith(Response.json({ name: "Sample" }));
    await settings();
    answerWith(Response.json({ message: "Down" }, { status: 502 }));
    expect(await settings()).toEqual({ name: "Sample" });
    // Neither another request, nor one that must be up to date, nor a refusal.
    const other = client.call("/store/settings", { cacheTags: ["settings"], query: { page: 2 } });
    await expect(other).rejects.toMatchObject({ status: 503 });
    await expect(client.call("/store/settings")).rejects.toMatchObject({ status: 503 });
    answerWith(Response.json({ message: "Gone" }, { status: 404 }));
    await expect(settings()).rejects.toMatchObject({ status: 404 });
  });

  it("proves that a request comes from the pages, never for the one of a visitor", async () => {
    const fetch = answerWith(Response.json({}));
    const secret = "shared";
    const client = new Backend({ url: "http://backend.test", secret });
    const sent = () => new Headers(fetch.mock.lastCall![1].headers).get("x-moduler-storefront");
    await client.call("/store/products", { cacheTags: ["catalog"] });
    expect(sent()).toBe(secret);
    fetch.mockResolvedValue(Response.json({}));
    await client.call("/store/products", { ip: "1.2.3.4" });
    expect(sent()).toBeNull();
  });

  it("forgets the answers nobody asked for lately", async () => {
    const client = backend();
    const product = (id: number) =>
      client.call(`/store/products/${id}`, { cacheTags: ["catalog"] });
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json({})));
    for (let id = 0; id < 200; id++) await product(id);
    await product(0);
    await product(200);
    answerWith(Response.json({ message: "Down" }, { status: 502 }));
    expect(await product(0)).toEqual({});
    await expect(product(1)).rejects.toMatchObject({ status: 503 });
  });
});

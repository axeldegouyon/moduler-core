import { beforeEach, expect, it, vi } from "vitest";
import { REVALIDATE_HEADER, Storefront } from "./storefront.js";

const logger = { warn: vi.fn() };
const storefrontWith = (http: typeof fetch, secret: string | undefined = "secret") =>
  new Storefront({ url: "http://storefront", secret, logger, http });
beforeEach(() => vi.clearAllMocks());

it("draws again what changed, and only that when it is known", async () => {
  const http = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response());
  const storefront = storefrontWith(http as typeof fetch);
  const about = { products: [{ id: "prod_1" }] };
  await storefront.refresh("catalog", about);
  await storefront.refresh("settings");
  expect(http.mock.calls.map(([url, init]) => [url, init!.body])).toEqual([
    ["http://storefront/api/store/revalidate?what=catalog", JSON.stringify(about)],
    ["http://storefront/api/store/revalidate?what=settings", undefined],
  ]);
  expect(http.mock.calls[1]![1]!.headers).toEqual({ [REVALIDATE_HEADER]: "secret" });
});

it("only reports a storefront that is down or refuses", async () => {
  await storefrontWith(async () => Promise.reject(new Error("down"))).refresh("catalog");
  await storefrontWith(async () => new Response(null, { status: 401 })).refresh("catalog");
  expect(logger.warn.mock.calls).toEqual([
    ["The storefront did not answer the refresh"],
    ["The storefront refused to refresh (401)"],
  ]);
});

it("does nothing without a secret", async () => {
  const http = vi.fn();
  await storefrontWith(http, "").refresh("catalog");
  expect(http).not.toHaveBeenCalled();
});

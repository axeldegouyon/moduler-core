import { type CdnContext, defineStoreConfig } from "@modulerjs/config";
import { cdnContract } from "@modulerjs/cdn-testkit";
import { describe, expect, it, vi } from "vitest";
import { cloudflare } from "./index.js";
import { CloudflareCdn } from "./server.js";

const ZONE = "0123456789abcdef0123456789abcdef";
const config = defineStoreConfig(
  {
    id: "sample",
    theme: "linen",
    defaultRegion: "fr",
    defaultLocale: "fr",
    locales: ["fr"],
    regions: [
      {
        id: "fr",
        name: "France",
        currency: "eur",
        countries: ["fr"],
        defaultLocale: "fr",
        vatRates: { fr: 20 },
      },
    ],
  },
  [cloudflare],
  {
    STORE_DOMAIN: "shop.test",
    STORE_CDN_ADAPTER_KEY: "cloudflare",
    STORE_CDN_CLOUDFLARE_ZONE_ID: ZONE,
  },
);

/** @param answer Cloudflare's answer. @returns The adapter, and the bodies it sent. */
function cdnWith(answer: () => Promise<Response> = async () => Response.json({})) {
  const http = vi.fn((_url: string, _init: RequestInit) => answer());
  const context: CdnContext = { config, env: { CLOUDFLARE_API_TOKEN: "secret-token" } };
  const cdn = new CloudflareCdn(context, http as unknown as typeof fetch);
  return { cdn, http, sent: () => http.mock.calls.map(([, { body }]) => JSON.parse(String(body))) };
}
const EVERYTHING = { hosts: ["shop.test"] };

describe("CloudflareCdn", () => {
  it("forgets pages by prefix and by address, with the token of the zone", async () => {
    const { cdn, http, sent } = cdnWith();
    await cdn.purge({ prefixes: ["/fr/products/lamp"], paths: ["/fr"] });
    expect(sent()).toEqual([
      { prefixes: ["shop.test/fr/products/lamp"] },
      { files: ["https://shop.test/fr"] },
    ]);
    const [url, { headers }] = http.mock.calls[0]!;
    expect(url).toBe(`https://api.cloudflare.com/client/v4/zones/${ZONE}/purge_cache`);
    expect(headers).toMatchObject({ authorization: "Bearer secret-token" });
  });

  it("forgets the whole store, not the other sites of the zone", async () => {
    const { cdn, sent } = cdnWith();
    await cdn.purge("all");
    await cdn.purge({ prefixes: Array.from({ length: 101 }, (_, i) => `/fr/${i}`), paths: [] });
    expect(sent()).toEqual([EVERYTHING, EVERYTHING]);
  });

  it("sends no empty request, which Cloudflare refuses", async () => {
    const { cdn, sent } = cdnWith();
    await cdn.purge({ prefixes: [], paths: ["/fr"] });
    expect(sent()).toEqual([{ files: ["https://shop.test/fr"] }]);
  });

  const contract = cdnContract(() => {
    let answer = async () => Response.json({});
    const { cdn, sent } = cdnWith(() => answer());
    const answers = {
      busy: async () => new Response(null, { status: 429 }),
      refused: async () => new Response(null, { status: 403 }),
      silent: () => Promise.reject(new Error("no route, secret-token")),
    };
    return {
      cdn,
      hasForgotten: (path) => {
        const isUnder = (start: string) => `shop.test${path}`.startsWith(start);
        return sent().some(
          ({ hosts = [], prefixes = [], files = [] }) =>
            hosts.includes("shop.test") ||
            prefixes.some(isUnder) ||
            files.includes(`https://shop.test${path}`),
        );
      },
      fail: (how) => {
        answer = answers[how];
      },
      secrets: ["secret-token"],
    };
  });
  for (const { name, run } of contract) it(name, run);
});

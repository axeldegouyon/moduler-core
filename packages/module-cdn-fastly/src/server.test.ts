import { defineStoreConfig, labelsOf } from "@modulerjs/config";
import { cdnContract } from "@modulerjs/cdn-testkit";
import { describe, expect, it } from "vitest";
import { fastly } from "./index.js";
import { FastlyCdn } from "./server.js";

const TOKEN = "secret-token";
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
  [fastly],
  {
    STORE_DOMAIN: "shop.test",
    STORE_CDN_ADAPTER_KEY: "fastly",
    STORE_CDN_FASTLY_SERVICE_ID: "SU1Z0isxPaozGVKXdv0eY",
  },
);

/** A Fastly that keeps the labels it is told to forget. */
class FakeFastly {
  readonly requests: { url: string; headers: Record<string, string>; keys: string[] }[] = [];
  answer: () => Promise<Response> = async () => Response.json({});

  http = async (url: string, init: RequestInit): Promise<Response> => {
    const { surrogate_keys: keys } = JSON.parse(String(init.body)) as { surrogate_keys: string[] };
    // Fastly refuses a longer list as a whole.
    if (keys.length > 256) return new Response(null, { status: 400 });
    const response = await this.answer();
    if (response.ok) this.requests.push({ url, headers: init.headers as never, keys });
    return response;
  };

  readonly cdn = new FastlyCdn(
    { config, env: { FASTLY_API_TOKEN: TOKEN } },
    this.http as unknown as typeof fetch,
  );
}

const ANSWERS = {
  busy: async () => new Response(null, { status: 429 }),
  refused: async () => new Response(null, { status: 403 }),
  silent: () => Promise.reject(new Error(`no route, token ${TOKEN}`)),
};

describe("FastlyCdn", () => {
  const contract = cdnContract(() => {
    const service = new FakeFastly();
    return {
      cdn: service.cdn,
      hasForgotten: (path) =>
        service.requests.some(({ keys }) => keys.some((key) => labelsOf(path).includes(key))),
      fail: (how) => {
        service.answer = ANSWERS[how];
      },
      secrets: [TOKEN],
    };
  });
  for (const { name, run } of contract) it(name, run);

  it("purges by label only, which a token without other rights may do", async () => {
    const service = new FakeFastly();
    await service.cdn.purge({ paths: ["/fr"], prefixes: ["/fr/products/lamp"] });
    await service.cdn.purge("all");
    expect(service.requests.map(({ keys }) => keys)).toEqual([
      ["=/fr", "/fr/products/lamp"],
      ["/"],
    ]);
    const [{ url, headers }] = service.requests as [(typeof service.requests)[0]];
    expect(url).toBe("https://api.fastly.com/service/SU1Z0isxPaozGVKXdv0eY/purge");
    expect(headers["fastly-key"]).toBe(TOKEN);
  });

  it("tells the store in which header it reads the labels", () => {
    expect(config.integrations[0]!.pageLabels).toEqual({
      header: "Surrogate-Key",
      separator: " ",
    });
  });
});

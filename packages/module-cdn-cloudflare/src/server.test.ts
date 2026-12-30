import { sampleConfig, sampleContext } from "@moduler/tests/contracts";
import { cdnContract, checkVisitors } from "@moduler/tests/contracts";
import { describe, expect, it, vi } from "vitest";
import cloudflare from "./index.ts";
import { CloudflareCdn } from "./server.ts";
import visitors from "../visitors.json" with { type: "json" };

const ZONE = "0123456789abcdef0123456789abcdef";
/** @param answer Cloudflare's answer. @returns The adapter, and the bodies it sent. */
function cdnWith(answer: () => Promise<Response> = async () => Response.json({})) {
  const http = vi.fn((_url: string, _init: RequestInit) => answer());
  const account = { settings: { zoneId: ZONE }, secrets: { apiToken: "secret-token" } };
  const context = sampleContext(cloudflare, account, sampleConfig({ domain: "shop.test" }));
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

it("says from which networks its visitors come", () => checkVisitors(visitors));

// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { storeProxy } from "./proxy.js";
import {
  ads,
  labels,
  type Overrides,
  stats,
  storeConfig,
  system,
  wallet,
} from "./testing/fixtures.js";

const SOURCE = { backendUrl: "http://backend.test", publishableKey: "pk_1" };

/** Answer as the backend does. @returns The recorded calls. */
function backendWith(over: Overrides = {}) {
  const read = vi.fn(async (_url: string) => Response.json(storeConfig(over)));
  vi.stubGlobal("fetch", read);
  return read;
}

/** @returns The answer to a visitor who reads French. */
function visit(path: string, over: Overrides = {}, cookie = "") {
  backendWith(over);
  const request = new NextRequest(`http://localhost:3000${path}`, {
    headers: { "accept-language": "fr", cookie },
  });
  return storeProxy(SOURCE)(request);
}

/** @returns The status of the answer, and the page that is shown or the address to go to. */
async function open(path: string, over?: Overrides, cookie?: string) {
  const { status, headers } = await visit(path, over, cookie);
  const target = headers.get("location") ?? headers.get("x-middleware-rewrite");
  return [status, target?.replace("http://localhost:3000", "")];
}

/** @returns The sources one directive allows. */
async function allowed(directive: string, over?: Overrides) {
  const policy = (await visit("/cart", over)).headers.get("content-security-policy")!;
  const rule = policy.split("; ").find((entry) => entry.startsWith(`${directive} `))!;
  return rule.split(" ").slice(1);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("storeProxy", () => {
  it("finds the page of an address, in the words of its language", async () => {
    expect(await open("/products/lamp?x=1")).toEqual([200, "/en/products/lamp?x=1"]);
    expect(await open("/fr/produits/lampe")).toEqual([200, "/fr/products/lampe"]);
    expect(await open("/fr-BE")).toEqual([200, "/fr-BE"]);
    expect(await open("/r/anna")).toEqual([200, "/en/r/anna"]);
  });

  it("sends any other way to write an address to the right one, for an hour", async () => {
    expect(await open("/en/products/lamp?utm=1")).toEqual([301, "/products/lamp?utm=1"]);
    expect(await open("/fr/products/lampe")).toEqual([301, "/fr/produits/lampe"]);
    // French was the main language.
    expect(await open("/produits/lampe")).toEqual([301, "/fr/produits/lampe"]);
    expect((await visit("/en")).headers.get("cache-control")).toBe("public, max-age=3600");
  });

  it("never sends a visitor to another site", async () => {
    for (const path of ["//evil.test", "/fr//evil.test", "/en//evil.test/products"]) {
      const [, target] = await open(path);
      expect(target).not.toMatch(/^(\/\/|http)/);
    }
  });

  it("opens the home page in the language of the visitor, and no other page", async () => {
    expect(await open("/")).toEqual([307, "/fr"]);
    expect(await open("/cart")).toEqual([200, "/en/cart"]);
    expect(await open("/", {}, "moduler_locale=en")).toEqual([200, "/en"]);
    expect(await open("/", {}, "moduler_locale=xx")).toEqual([307, "/fr"]);
  });

  it("lets no cache keep the home page that depends on the visitor", async () => {
    const kept = async (path: string, over?: Overrides, cookie?: string) =>
      (await visit(path, over, cookie)).headers.get("cache-control");
    expect(await kept("/")).toBe("private, no-store");
    expect(await kept("/", {}, "moduler_locale=en")).toBe("private, no-store");
    expect(await kept("/fr")).toBeNull();
    const [region] = storeConfig().regions;
    expect(await kept("/", { setup: { locales: ["en"], regions: [region!] } })).toBeNull();
  });

  it("labels the pages for a CDN that forgets by label, and for no other", async () => {
    const modules = [{ module: labels }];
    const page = await visit("/fr/produits/lampe?color=red", { modules });
    expect(page.headers.get("x-labels")).toBe(
      "/,=/fr/produits/lampe,/fr,/fr/produits,/fr/produits/lampe",
    );
    expect((await visit("/fr")).headers.get("x-labels")).toBeNull();
  });

  it("allows only the third parties of the modules that are on", async () => {
    const scripts = await allowed("script-src");
    expect(scripts).toContain("https://bank.example.test");
    expect(scripts.join(" ")).not.toMatch(/ads\.example|unsafe-eval/);
    expect((await visit("/cart")).headers.get("permissions-policy")).toBe(
      'camera=(), microphone=(), geolocation=(), payment=(self "https://bank.example.test")',
    );
    expect(await allowed("frame-ancestors")).toEqual(["'none'"]);
    expect(await allowed("frame-src")).toEqual(["'none'"]);
    const over = {
      modules: [
        { module: system },
        { module: wallet },
        { module: ads, settings: { account: "1" } },
        { module: stats, settings: { site: "1" } },
      ],
    };
    expect(await allowed("script-src", over)).not.toContain("https://bank.example.test");
    expect(await allowed("frame-src", over)).toEqual([
      "https://pay.example.test",
      "https://ads.example.test",
    ]);
    expect(await allowed("connect-src", over)).toEqual(["'self'", "https://stats.example.test"]);
  });

  it("requires HTTPS everywhere but on the developer's machine", async () => {
    const online = { domain: "shop.example" };
    expect((await visit("/cart", online)).headers.get("strict-transport-security")).toContain(
      "max-age",
    );
    expect((await visit("/cart")).headers.has("strict-transport-security")).toBe(false);
  });

  it("asks to come back while the backend has never answered, then opens", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    const run = storeProxy(SOURCE);
    const open = () => run(new NextRequest("http://localhost:3000/cart"));
    const answer = await open();
    expect([answer.status, answer.headers.get("retry-after")]).toEqual([503, "10"]);
    backendWith();
    expect((await open()).status).toBe(200);
  });

  it("keeps the last config while the backend does not answer", async () => {
    vi.useFakeTimers();
    backendWith();
    const run = storeProxy(SOURCE);
    const status = async () => (await run(new NextRequest("http://localhost:3000/cart"))).status;
    expect(await status()).toBe(200);
    const failing = vi.fn().mockRejectedValue(new Error("down"));
    vi.stubGlobal("fetch", failing);
    vi.advanceTimersByTime(11_000);
    expect(await status()).toBe(200);
    await vi.waitFor(() => expect(failing).toHaveBeenCalledTimes(1));
    expect(await status()).toBe(200);
  });
});

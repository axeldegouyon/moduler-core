import { describe, expect, it } from "vitest";
import { parseHandle } from "../affiliates/referral.js";
import { parseChoice } from "../consent/choice.js";
import { formatDate, formatPrice } from "../client/format.js";
import { pickLocale } from "../proxy.js";
import { storeConfig } from "../testing/fixtures.js";
import { CookieJar } from "./cookies.js";
import { regionOf, toPublicConfig } from "./public-config.js";
import { FORWARDED_ROUTES, matchRoute } from "./routes.js";

describe("regionOf", () => {
  it.each([
    ["en", "eu"],
    ["fr", "eu"],
    ["fr-BE", "be"],
    ["fr-DE", "eu"],
    ["fr-US", "eu"],
  ])("finds the market of %s", (locale, region) => {
    expect(regionOf(storeConfig(), locale).id).toBe(region);
  });
});

describe("toPublicConfig", () => {
  it("never names a secret, even one of the environment", () => {
    const text = JSON.stringify(toPublicConfig(storeConfig()));
    expect(text).not.toMatch(/env|secret|webhook/i);
    expect(text).toContain("pk_example");
  });
});

describe("CookieJar", () => {
  it("hides its cookies from scripts and requires HTTPS outside development", () => {
    const jar = new CookieJar("moduler_cart=a%20b; broken=%E0%A4%A; =x", true);
    const headers = new Headers();
    expect(jar.get("cart")).toBe("a b");
    expect(jar.read("broken")).toBeUndefined();
    jar.set("customer", "token");
    jar.set("cart", null);
    jar.writeTo(headers);
    expect(jar.get("cart")).toBeUndefined();
    expect(headers.getSetCookie()).toEqual([
      "moduler_customer=token; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax; Secure",
      "moduler_cart=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax; Secure",
    ]);
  });
});

describe("matchRoute", () => {
  const find = (method: string, path: string) => matchRoute(FORWARDED_ROUTES, method, path);

  it("prefers a route without parameters", () => {
    expect(find("POST", "subscriptions/link")!.route.session).toBeUndefined();
    expect(find("POST", "subscriptions/subs_1")).toMatchObject({ params: { id: "subs_1" } });
  });

  it.each([
    ["GET", "carts/cart_1"],
    ["DELETE", "cards/.."],
    ["DELETE", "cards/%2e%2e"],
    ["POST", "one-click/a/b/pay"],
    ["GET", "consent"],
    ["GET", ""],
  ])("refuses %s %s", (method, path) => {
    expect(find(method, path)).toBeNull();
  });
});

describe("parseChoice", () => {
  const at = Date.UTC(2026, 0, 1);
  const choice = { subjectId: "s", analytics: true, marketing: "yes", policyVersion: "1", at };

  it("reads a choice, and only a clear yes is one", () => {
    expect(parseChoice(JSON.stringify(choice), 182, at)).toMatchObject({
      analytics: true,
      marketing: false,
    });
  });

  it("asks again once the choice is too old, and when the cookie was tampered with", () => {
    const later = at + 182 * 86_400_000;
    expect(parseChoice(JSON.stringify(choice), 182, later)).toBeNull();
    expect(parseChoice("{")).toBeNull();
    expect(parseChoice("null")).toBeNull();
    expect(parseChoice(undefined)).toBeNull();
  });
});

describe("parseHandle", () => {
  it("accepts handles only", () => {
    expect(parseHandle("Anna-1")).toBe("anna-1");
    expect(parseHandle("a/b")).toBeNull();
    expect(parseHandle(undefined)).toBeNull();
  });
});

describe("formats", () => {
  it("writes prices and days in the reader's way", () => {
    expect(formatPrice(12.5, "eur", "fr").replace(/\s/g, " ")).toBe("12,50 €");
    expect(formatDate("2026-01-05", "en", true)).toBe("January 5, 2026");
  });
});

describe("pickLocale", () => {
  it.each([
    [null, "en"],
    ["fr-BE,fr;q=0.9", "fr-BE"],
    ["fr-CA", "fr"],
    ["de, en;q=0.5", "en"],
    ["fr;q=0.1, en-GB;q=0.8", "en"],
    ["fr;q=0", "en"],
  ])("reads %s", (header, locale) => {
    expect(pickLocale(storeConfig(), header)).toBe(locale);
  });
});

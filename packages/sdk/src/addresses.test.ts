import { describe, expect, it } from "vitest";
import { CORE_SECTIONS, isPagePath, publicPath, readAddress } from "./addresses.js";

const store = { defaultLocale: "fr", locales: ["fr", "fr-BE", "en", "es"] };

describe("the words of the sections", () => {
  it("are plain words, and none names two sections", () => {
    const named = new Map<string, string>();
    for (const [section, words] of Object.entries(CORE_SECTIONS)) {
      for (const word of [section, ...Object.values(words)]) {
        expect(word).toMatch(/^[a-z-]+$/);
        expect(named.get(word) ?? section, word).toBe(section);
        named.set(word, section);
      }
    }
  });
});

describe("publicPath", () => {
  it.each([
    ["fr", "/", "/"],
    ["en", "/", "/en"],
    ["fr", "/products/tasse", "/produits/tasse"],
    ["fr-BE", "/products/tasse", "/fr-BE/produits/tasse"],
    ["en", "/products/mug", "/en/products/mug"],
    ["es", "/article", "/es/articulo"],
    ["es", "/article?tag=1#top", "/es/articulo?tag=1#top"],
    ["fr", "/categories/tasses/page/2", "/categories/tasses/page/2"],
    ["fr", "/cgv", "/cgv"],
    ["en", "/cart?step=2", "/en/cart?step=2"],
    ["fr", "/?x=1", "/?x=1"],
    ["en", "/?x=1", "/en?x=1"],
  ])("writes in %s the address of %s", (locale, path, address) => {
    expect(publicPath(store, locale, path)).toBe(address);
  });
});

describe("readAddress", () => {
  it.each([
    ["/", "fr", "/"],
    ["/en", "en", "/"],
    ["/produits/tasse", "fr", "/products/tasse"],
    ["/en/products/mug", "en", "/products/mug"],
    ["/es/articulo", "es", "/article"],
    ["/cgv", "fr", "/cgv"],
    ["/fr-BE/cart", "fr-BE", "/cart"],
  ])("reads %s, as visitors see it", (address, locale, path) => {
    expect(readAddress(store, address)).toEqual({ locale, path });
    expect(publicPath(store, locale, path)).toBe(address);
  });

  it.each([
    ["the main language with its folder", "/fr/produits/tasse", "/produits/tasse"],
    ["the words of another language", "/en/produits/tasse", "/en/products/tasse"],
    ["a former main language", "/products/mug", "/en/products/mug"],
    ["a language that the store does not have", "/produkte/tasse", "/produits/tasse"],
    ["what is no address of the store", "/fr//evil.test/x", "/evil.test/x"],
  ])("knows %s", (_name, address, right) => {
    const { locale, path } = readAddress(store, address);
    expect(publicPath(store, locale, path)).toBe(right);
  });
});

describe("isPagePath", () => {
  it("accepts a plain word that the store does not use", () => {
    for (const path of ["our-story", "cgv", "articles-of-law", "faq"]) {
      expect(isPagePath(path), path).toBe(true);
    }
  });

  it("refuses the words of the modules, which come first", () => {
    const modules = [{ addresses: { review: { fr: "avis" } } }];
    expect(isPagePath("avis")).toBe(true);
    for (const path of ["review", "avis"]) expect(isPagePath(path, modules), path).toBe(false);
    expect(publicPath({ ...store, modules }, "fr", "/review")).toBe("/avis");
    expect(readAddress({ ...store, modules }, "/avis")).toEqual({ locale: "fr", path: "/review" });
  });

  it.each([
    ["no plain path", ["", "../x", "a b", "A", "-a", "a/b", "a--b"]],
    ["a route of the store", ["cart", "checkout", "api", "theme"]],
    ["the word of a section", ["products", "produits", "kategorien", "articulo"]],
    ["a language, even one to come", ["fr", "en", "ja", "fr-be"]],
  ])("refuses %s", (_name, paths) => {
    for (const path of paths) expect(isPagePath(path), path).toBe(false);
  });
});

import { pathFromTitle } from "@moduler/config/browser";
import { describe, expect, it } from "vitest";
import { isPagePath, publicPath, readAddress, SECTION_WORDS } from "./addresses.js";
import { INTERFACES } from "./interface.js";
import { SAMPLE_PAGES } from "./pages.js";

const store = { defaultLocale: "fr", locales: ["fr", "fr-BE", "en", "es"] };

describe("the words of the sections", () => {
  it("exist in every language, and none names two sections", () => {
    expect(Object.keys(SECTION_WORDS).sort()).toEqual(Object.keys(INTERFACES).sort());
    const named = new Map<string, string>();
    for (const words of Object.values(SECTION_WORDS)) {
      for (const [section, word] of Object.entries(words)) {
        expect(word).toMatch(/^[a-z]+$/);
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
    ["/r/anna", "fr", "/r/anna"],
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

  it.each(Object.keys(SAMPLE_PAGES))("accepts the titles of the first pages in %s", (language) => {
    const paths = Object.values(SAMPLE_PAGES[language]!).map(({ title }) => pathFromTitle(title));
    for (const path of paths) expect(isPagePath(path), path).toBe(true);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it.each([
    ["no plain path", ["", "../x", "a b", "A", "-a", "a/b", "a--b"]],
    ["a route of the store", ["cart", "checkout", "api", "r", "theme"]],
    ["the word of a section", ["products", "produits", "kategorien", "articulo"]],
    ["a language, even one to come", ["fr", "en", "ja", "fr-be"]],
  ])("refuses %s", (_name, paths) => {
    for (const path of paths) expect(isPagePath(path), path).toBe(false);
  });
});

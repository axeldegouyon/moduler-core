import { describe, expect, it } from "vitest";
import { countryIn, marketOf, regionOf } from "./market.js";

const region = (id: string, defaultLocale: string, countries: string[]) => ({
  ...{ id, defaultLocale, countries, currency: "eur" },
});
const STORE = {
  regions: [region("eu", "en", ["fr", "de"]), region("be", "fr-BE", ["be"])],
  defaultRegion: "eu",
};

describe("regionOf", () => {
  it.each([
    ["en", "eu"],
    ["fr", "eu"],
    ["fr-BE", "be"],
    ["fr-DE", "eu"],
    ["fr-US", "eu"],
  ])("finds the region of %s", (locale, id) => {
    expect(regionOf(STORE, locale).id).toBe(id);
  });
});

describe("countryIn", () => {
  it.each([
    [["de", "fr"], "de"],
    [[null, undefined, "", "de"], "de"],
    [["us", "de"], "de"],
    [["us"], "fr"],
    [[], "fr"],
  ])("reads %j as %s", (guesses, country) => {
    expect(countryIn(["fr", "de"], ...guesses)).toBe(country);
  });
});

describe("marketOf", () => {
  it.each([
    ["en", "fr"],
    ["fr-DE", "de"],
    ["fr-US", "fr"],
    ["fr-BE", "be"],
  ])("finds the country of %s", (locale, country) => {
    expect(marketOf(STORE, locale)).toMatchObject({ currency: "eur", country });
  });
});

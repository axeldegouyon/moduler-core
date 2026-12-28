import { describe, expect, it } from "vitest";
import { stripeUnits, toMinorUnits } from "./units.ts";

describe("stripeUnits", () => {
  it.each([
    ["eur", 100],
    ["jpy", 1],
    ["ugx", 100],
    ["kwd", 1000],
  ])("counts %s in units of 1/%s", (currency, units) => {
    expect(stripeUnits(currency)).toBe(units);
  });
});

describe("toMinorUnits", () => {
  it.each([
    [19.99, "eur", 1999],
    [500, "jpy", 500],
    [500, "vnd", 500],
    [5.123, "kwd", 5130],
    [5.4, "isk", 500],
  ])("writes %s %s as %s", (amount, currency, units) => {
    expect(toMinorUnits(amount, currency)).toBe(units);
  });
});

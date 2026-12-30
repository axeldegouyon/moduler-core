import { describe, expect, it } from "vitest";
import { lowestPriorPrice } from "./history.js";
import { type PriceRules, shownHistory, sourceOf } from "./rules.js";

const TYPED: PriceRules = {
  ...{ main: "eur", method: "price_per_currency" },
  ...{ rates: {}, countries: {}, roundTo: {}, takeOff: {} },
};
const CONVERTED: PriceRules = { ...TYPED, method: "converted", rates: { usd: 1.1, jpy: 160 } };

/** What a market pays for an amount that was typed. */
const priceOf = (rules: Partial<PriceRules>, amount: number, currency = "usd", country = "us") =>
  sourceOf({ ...CONVERTED, ...rules }, { currency, country })?.compute(amount);

describe("the price of a market", () => {
  it("is the one that was typed in its currency, untouched", () => {
    const rules = { ...TYPED, roundTo: { usd: 1 }, takeOff: { usd: 0.01 } };
    const source = sourceOf(rules, { currency: "usd", country: "us" })!;
    expect([source.currency, source.compute(12.34)]).toEqual(["usd", 12.34]);
  });

  it("comes from the main currency when the store converts it", () => {
    expect(sourceOf(CONVERTED, { currency: "usd", country: null })?.currency).toBe("eur");
    expect(priceOf({}, 20)).toBe(22);
    // The yen has no decimals.
    expect(priceOf({}, 19.99, "jpy")).toBe(3198);
    expect(priceOf({}, 20, "eur")).toBe(20);
  });

  it("does not exist without a rate", () => {
    expect(priceOf({}, 20, "gbp")).toBeUndefined();
  });

  it("follows the country, whatever the method", () => {
    const countries = { us: 1.2 };
    expect(priceOf({ countries }, 20)).toBe(26.4);
    expect(priceOf({ ...TYPED, countries }, 20)).toBe(24);
    expect(priceOf({ ...TYPED, countries }, 20, "usd", "ca")).toBe(20);
  });

  it.each([
    [{ usd: 1 }, { usd: 0.01 }, 20, 21.99],
    [{ usd: 5 }, {}, 20, 20],
    [{ usd: 0.05 }, {}, 17.31, 19.05],
    // A small price never becomes free, or less.
    [{ usd: 10 }, { usd: 0.01 }, 1, 9.99],
    [{ usd: 1 }, { usd: 0.01 }, 0, 0],
  ])("is rounded to %j less %j", (roundTo, takeOff, typed, shown) => {
    expect(priceOf({ roundTo, takeOff }, typed)).toBe(shown);
  });
});

describe("the history that a market saw", () => {
  const day = (number: number) => new Date(Date.UTC(2026, 0, number));
  const change = (at: number, amount: number, on_sale = false, currency_code = "eur") => ({
    ...{ changed_at: day(at), amount, on_sale, currency_code },
  });

  it("changes with the rate, so the lowest price before a sale is one that was shown", () => {
    const rules = [
      { changed_at: new Date(0), rules: { ...CONVERTED, rates: { usd: 1 } } },
      { changed_at: day(10), rules: { ...CONVERTED, rates: { usd: 1.5 } } },
    ];
    const typed = [change(1, 100), change(20, 80, true)];
    const seen = shownHistory(typed, rules, { currency: "usd", country: "us" });
    expect(seen.map(({ amount }) => amount)).toEqual([100, 150, 120]);
    expect(lowestPriorPrice(seen)).toBe(100);
    // In the main currency, nothing happened on the tenth.
    const main = shownHistory(typed, rules, { currency: "eur", country: "fr" });
    expect(lowestPriorPrice(main)).toBe(100);
  });

  it("goes from the prices that were typed to those that are converted", () => {
    const rules = [
      { changed_at: new Date(0), rules: TYPED },
      { changed_at: day(5), rules: CONVERTED },
    ];
    const typed = [change(1, 10), change(1, 9, false, "usd")];
    const seen = shownHistory(typed, rules, { currency: "usd", country: "us" });
    expect(seen.map(({ amount }) => amount)).toEqual([9, 11]);
  });
});

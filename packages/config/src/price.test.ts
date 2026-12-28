import { describe, expect, it } from "vitest";
import { decimalsOf, roundMoney, subscriptionPrice } from "./price.js";

describe("roundMoney", () => {
  it.each([
    [10.075, 10.08],
    [8.165, 8.17],
    [1.005, 1.01],
    [-1.005, -1.01],
    [8.54 * 0.25, 2.14],
    [1.0049, 1],
    [0.1 + 0.2, 0.3],
    [0, 0],
    [123_456_789.125, 123_456_789.13],
  ])("rounds %d to %d", (amount, expected) => expect(roundMoney(amount, "eur")).toBe(expected));

  it.each([
    ["jpy", 1110.6, 1111],
    ["JPY", 0.5, 1],
    ["krw", 999.4, 999],
    ["kwd", 1.23456, 1.235],
    ["eur", 1.23456, 1.23],
  ])("keeps the decimals that %s has", (currency, amount, expected) =>
    expect(roundMoney(amount, currency)).toBe(expected),
  );

  it("gives what the same computation gives with whole numbers", () => {
    const wrong: string[] = [];
    for (let price = 1; price <= 20_000; price += 1) {
      for (const percent of [5, 10, 15, 20, 25, 33]) {
        const expected = Math.floor((price * percent + 50) / 100) / 100;
        const found = roundMoney((price / 100) * (percent / 100), "eur");
        if (found !== expected) wrong.push(`${price} × ${percent} %: ${found}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

it("knows the decimals of a currency", () => {
  expect(["eur", "usd", "jpy", "KWD"].map((currency) => decimalsOf(currency))).toEqual([
    2, 2, 0, 3,
  ]);
  expect(() => decimalsOf("euro")).toThrow(RangeError);
});

describe("subscriptionPrice", () => {
  it.each([
    [1.15, 10, 1.04],
    [1.38, 25, 1.04],
    [20, 10, 18],
    [19.99, 0, 19.99],
  ])("takes the discount off %d - %d %%", (amount, percent, expected) =>
    expect(subscriptionPrice(amount, "eur", percent)).toBe(expected),
  );

  it("gives whole yens", () => expect(subscriptionPrice(1234, "jpy", 10)).toBe(1111));
});

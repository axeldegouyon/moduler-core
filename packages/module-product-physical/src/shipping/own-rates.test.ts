import { describe, expect, it } from "vitest";
import { sampleConfig } from "@moduler/tests/contracts";
import { ownRatesProblems, ownRatesSchema, toRateTable } from "./own-rates.ts";

const { regions } = sampleConfig();
const [method] = ownRatesSchema.parse({}).methods;
const price = (countries: string[], upToG: number, amount: number) => ({
  countries,
  upToG,
  amount,
});
const ratesOf = (prices: ReturnType<typeof price>[]) => ({ methods: [{ ...method!, prices }] });

describe("the shipping prices of a store", () => {
  it("start with one for every country, so that a new store can deliver", () => {
    const { methods, rates } = toRateTable(ownRatesSchema.parse({}), regions);
    expect(methods).toEqual([{ code: "standard", name: "Standard" }]);
    expect(rates.map(({ countryCode }) => countryCode)).toEqual(regions[0]!.countries);
    expect(rates[0]).toMatchObject({
      weightFromG: 0,
      weightToG: 30_001,
      cost: { amount: 4.9, currencyCode: "eur" },
    });
  });

  it("follow the weight without a gap, and a country may have its own", () => {
    const prices = [price([], 2000, 6), price([], 500, 4), price(["be"], 1000, 5)];
    const { rates } = toRateTable(ratesOf(prices), regions);
    const rows = (country: string) =>
      rates
        .filter(({ countryCode }) => countryCode === country)
        .map(({ weightFromG, weightToG, cost }) => [weightFromG, weightToG, cost.amount]);
    expect(rows("fr")).toEqual([
      [0, 501, 4],
      [501, 2001, 6],
    ]);
    expect(rows("be")).toEqual([[0, 1001, 5]]);
  });

  it("are refused when they contradict each other or the regions", () => {
    expect(ownRatesProblems(ownRatesSchema.parse({}), regions)).toEqual([]);
    const wrong = ratesOf([price(["us"], 10, 1), price([], 10, 1), price([], 10, 2)]);
    expect(ownRatesProblems(wrong, regions)).toEqual([
      "Standard: the store does not sell to us",
      "Standard: two prices for the same country and weight",
    ]);
    const late = { methods: [{ ...method!, handling: { min: 3, max: 1 } }, method!] };
    expect(ownRatesProblems(late, regions)).toHaveLength(2);
  });
});

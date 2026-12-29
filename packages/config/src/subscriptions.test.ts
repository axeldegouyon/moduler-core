import { describe, expect, it } from "vitest";
import { type StoreFileOf, storeFileSchema } from "./store-file.js";
import { subscriptionIntervalsSchema } from "./subscriptions.js";

describe("the intervals of a product", () => {
  it("are given once each, the shortest first", () => {
    expect(subscriptionIntervalsSchema.parse([60, 14, 60, 45])).toEqual([14, 45, 60]);
    expect(subscriptionIntervalsSchema.parse([])).toEqual([]);
  });

  it.each([
    ["a text", "30"],
    ["zero", [0]],
    ["a fraction", [7.5]],
    ["a negative", [30, -1]],
  ])("refuse %s", (_name, value) =>
    expect(subscriptionIntervalsSchema.safeParse(value).success).toBe(false),
  );
});

describe("subscriptions in a catalog", () => {
  const file = (over: object) => ({
    type: "product",
    products: [
      {
        handle: "mug",
        title: "Mug",
        variants: [{ sku: "MUG", title: "Mug", weightG: 100, prices: { eur: 10 } }],
        ...over,
      },
    ],
  });

  it("are chosen per product, and off by default", () => {
    const intervalsOf = (over: object) =>
      (storeFileSchema.parse(file(over)) as StoreFileOf<"product">).products[0]!
        .subscriptionIntervalsDays;
    expect(intervalsOf({})).toEqual([]);
    expect(intervalsOf({ subscriptionIntervalsDays: [30, 14] })).toEqual([14, 30]);
  });

  it("refuse an interval that is not a number of days", () => {
    expect(storeFileSchema.safeParse(file({ subscriptionIntervalsDays: [0] })).success).toBe(false);
  });
});

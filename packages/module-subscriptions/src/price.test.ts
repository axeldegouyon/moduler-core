import { describe, expect, it } from "vitest";
import { subscriptionPrice } from "./price.ts";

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

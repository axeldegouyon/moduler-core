import { describe, expect, it } from "vitest";
import { lowestPriorPrice } from "./history.js";

const from = (day: string, amount: number, on_sale = false) => ({
  ...{ changed_at: new Date(day), amount, on_sale },
});

describe("the lowest price before a sale", () => {
  it("is the one of the 30 days before it, whatever changes during the sale", () => {
    const history = [
      from("2026-12-02", 14, true),
      from("2026-10-01", 5),
      from("2026-10-20", 18),
      from("2026-11-20", 20),
      from("2026-12-01", 15, true),
    ];
    expect(lowestPriorPrice(history)).toBe(18);
  });

  it("counts an earlier sale, so that a short price rise hides nothing", () => {
    const history = [
      from("2026-11-10", 12, true),
      from("2026-11-20", 25),
      from("2026-12-01", 15, true),
    ];
    expect(lowestPriorPrice(history)).toBe(12);
  });

  it("is the last one, even when it did not change for months", () => {
    expect(lowestPriorPrice([from("2026-01-01", 20), from("2026-11-20", 15, true)])).toBe(20);
  });

  it.each([
    ["is not on sale", [from("2026-11-10", 20, true), from("2026-11-20", 20)]],
    ["was never sold at another price", [from("2026-11-20", 15, true)]],
    ["has no history", []],
  ])("is nothing when the variant %s", (_reason, history) => {
    expect(lowestPriorPrice(history)).toBeNull();
  });
});

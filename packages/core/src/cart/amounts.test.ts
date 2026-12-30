import { decimalsOf, roundMoney } from "@moduler/contracts";
import { expect, it } from "vitest";
import { splitVat } from "../platform/vat.js";
import { discountOf, share, vatInside } from "./amounts.js";

/** A generator of numbers that gives the same ones each time: a failure can be played again. */
function randomFrom(seed: number): (max: number) => number {
  let state = seed;
  return (max) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * max);
  };
}
const sum = (amounts: readonly number[], currency: string) =>
  roundMoney(
    amounts.reduce((total, one) => total + one, 0),
    currency,
  );

it("shares an amount to the last cent", () => {
  expect(share(10, [1, 1, 1], "eur")).toEqual([3.34, 3.33, 3.33]);
  expect(share(100, [30, 70], "jpy")).toEqual([30, 70]);
  expect(share(0.3, [0.1, 0.1, 0.1], "eur")).toEqual([0.1, 0.1, 0.1]);
  expect(share(5, [0, 0], "eur")).toEqual([0, 0]);
});

it("never takes more than what is left", () => {
  expect(discountOf([5, 5], { kind: "FIXED", value: 25 }, "eur")).toEqual([5, 5]);
  expect(discountOf([19.99, 0], { kind: "PERCENT", value: 10 }, "eur")).toEqual([2, 0]);
});

it("keeps the sums exact on thousands of carts", () => {
  const random = randomFrom(20_261_229);
  for (let index = 0; index < 5_000; index++) {
    const currency = ["eur", "jpy", "kwd"][index % 3]!;
    const unit = 10 ** decimalsOf(currency);
    const amounts = Array.from({ length: 1 + random(8) }, () => random(200 * unit) / unit);
    const discount =
      index % 2 === 0
        ? { kind: "PERCENT" as const, value: random(101) }
        : { kind: "FIXED" as const, value: random(500 * unit) / unit };
    const total = sum(amounts, currency);
    const off = discountOf(amounts, discount, currency);
    const wanted =
      discount.kind === "PERCENT"
        ? roundMoney((total * discount.value) / 100, currency)
        : Math.min(discount.value, total);
    expect(sum(off, currency)).toBe(wanted);
    const left = amounts.map((amount, line) => roundMoney(amount - off[line]!, currency));
    expect(Math.min(...left)).toBeGreaterThanOrEqual(0);
    const parts = left.map((one) => ({ total: one, rate: [0, 5.5, 20][random(3)]! }));
    const taxes = vatInside(parts, currency);
    for (const rate of [0, 5.5, 20]) {
      const own = parts.flatMap((part, line) => (part.rate === rate ? [line] : []));
      const invoiced = splitVat(
        sum(
          own.map((line) => parts[line]!.total),
          currency,
        ),
        rate,
        currency,
      );
      expect(
        sum(
          own.map((line) => taxes[line]!),
          currency,
        ),
      ).toBe(invoiced.vat);
    }
    taxes.forEach((tax, line) => expect(tax).toBeLessThanOrEqual(parts[line]!.total));
  }
});

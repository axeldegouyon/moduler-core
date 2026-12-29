import { describe, expect, it } from "vitest";
import { remainingVat, splitVat, spreadCredit, type VatAmounts, vatByRate } from "./vat.js";

const sum = (lines: VatAmounts[]) =>
  Math.round(lines.reduce((total, { net, vat }) => total + net + vat, 0) * 100) / 100;

describe("the VAT of an invoice", () => {
  it("splits an amount without losing a cent", () => {
    expect(splitVat(120, 20, "eur")).toEqual({ rate: 20, net: 100, vat: 20 });
    expect(splitVat(9.99, 20, "eur")).toEqual({ rate: 20, net: 8.32, vat: 1.67 });
    expect(splitVat(50, 0, "eur")).toEqual({ rate: 0, net: 50, vat: 0 });
  });

  it("rounds once per rate, not once per item", () => {
    const lines = Array.from({ length: 3 }, () => ({ rate: 20, gross: 0.1 }));
    expect(vatByRate([...lines, { rate: 5.5, gross: 10.55 }], "eur")).toEqual([
      { rate: 5.5, net: 10, vat: 0.55 },
      { rate: 20, net: 0.25, vat: 0.05 },
    ]);
  });

  it("gives everything back after any series of refunds", () => {
    const invoiced = vatByRate(
      [
        { rate: 20, gross: 33.33 },
        { rate: 5.5, gross: 19.99 },
        { rate: 0, gross: 7.01 },
      ],
      "eur",
    );
    const credited: VatAmounts[] = [];
    for (const amount of [0.01, 10, 17.77, 0.02, 999]) {
      const credit = spreadCredit(amount, remainingVat(invoiced, credited, "eur"), "eur");
      expect(credit.every(({ net, vat }) => net >= 0 && vat >= 0)).toBe(true);
      credited.push(...credit);
    }
    expect(sum(credited)).toBe(60.33);
    expect(remainingVat(invoiced, credited, "eur").every(({ net, vat }) => !net && !vat)).toBe(
      true,
    );
    expect(spreadCredit(5, remainingVat(invoiced, credited, "eur"), "eur")).toEqual([]);
  });

  it("credits the exact amount of a refund", () => {
    const invoiced = vatByRate(
      [
        { rate: 20, gross: 80 },
        { rate: 10, gross: 40 },
      ],
      "eur",
    );
    const credit = spreadCredit(10, invoiced, "eur");
    expect(sum(credit)).toBe(10);
    expect(credit.map((line) => sum([line]))).toEqual([3.33, 6.67]);
  });

  it("keeps whole yens, and loses none", () => {
    const invoiced = vatByRate(
      [
        { rate: 10, gross: 1110.6 },
        { rate: 8, gross: 555 },
      ],
      "jpy",
    );
    expect(invoiced).toEqual([
      { rate: 8, net: 514, vat: 41 },
      { rate: 10, net: 1010, vat: 101 },
    ]);
    const credit = spreadCredit(333, invoiced, "jpy");
    expect(credit.flatMap(({ net, vat }) => [net, vat]).every(Number.isInteger)).toBe(true);
    expect(sum(credit)).toBe(333);
  });
});

import { decimalsOf, roundMoney } from "@moduler/contracts";
import { splitVat } from "../platform/vat.js";

/** What a promotion takes off. */
export interface Discount {
  kind: "PERCENT" | "FIXED";
  value: number;
}

/**
 * Share an amount between several others, in proportion, to the last cent.
 *
 * @param amount What is shared: never more than the sum of the others.
 * @param weights The others.
 * @param currency Their currency.
 * @returns The shares, whose sum is exactly the amount. None is above its weight.
 */
export function share(amount: number, weights: readonly number[], currency: string): number[] {
  const unit = 10 ** decimalsOf(currency);
  const sum = weights.reduce((total, weight) => total + weight, 0);
  if (sum === 0) return weights.map(() => 0);
  const units = Math.round(amount * unit);
  // 15 digits are exact: without it, 3 × 0.1 would leave a cent behind.
  const exact = weights.map((weight) => Number(((units * weight) / sum).toPrecision(15)));
  const shares = exact.map(Math.floor);
  let left = units - shares.reduce((total, one) => total + one, 0);
  // What was cut the most gets the units that are left.
  const order = exact
    .map((value, index) => ({ index, cut: value - shares[index]! }))
    .sort((a, b) => b.cut - a.cut || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    shares[index]! += 1;
    left -= 1;
  }
  return shares.map((one) => roundMoney(one / unit, currency));
}

/**
 * Take a discount off some amounts.
 *
 * @param amounts What is left to pay for each; 0 for one that the discount does not concern.
 * @param discount The discount.
 * @param currency The currency.
 * @returns What is taken off each.
 */
export function discountOf(
  amounts: readonly number[],
  { kind, value }: Discount,
  currency: string,
): number[] {
  const sum = roundMoney(
    amounts.reduce((total, one) => total + one, 0),
    currency,
  );
  const off = kind === "PERCENT" ? roundMoney((sum * value) / 100, currency) : Math.min(value, sum);
  return share(off, amounts, currency);
}

/**
 * Find the VAT that is inside some amounts. It is computed on the sum of each rate, as the invoice
 * does, then shared: the lines always add up to the invoice.
 *
 * @param parts Amounts with their VAT, and its rate in percent.
 * @param currency The currency.
 * @returns The VAT of each.
 */
export function vatInside(
  parts: readonly { total: number; rate: number }[],
  currency: string,
): number[] {
  const taxes = parts.map(() => 0);
  for (const rate of new Set(parts.map((part) => part.rate))) {
    const own = parts.flatMap((part, index) => (part.rate === rate ? [index] : []));
    const totals = own.map((index) => parts[index]!.total);
    const sum = roundMoney(
      totals.reduce((total, one) => total + one, 0),
      currency,
    );
    const shares = share(splitVat(sum, rate, currency).vat, totals, currency);
    own.forEach((index, position) => (taxes[index] = shares[position]!));
  }
  return taxes;
}

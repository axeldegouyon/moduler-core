import { mainCurrency, roundMoney, type StoreConfig } from "@moduler/contracts";
import type { PriceChange } from "./history.js";

/** Digits that a division keeps exact: 0.3 / 0.1 is 2.9999999999999996. */
const EXACT_DIGITS = 12;

/** How the store makes its prices, at a moment. */
export type PriceRules = StoreConfig["prices"] & {
  /** The currency that operators type the prices in when the others come from it. */
  main: string;
};

/** Who sees a price. */
export interface Market {
  currency: string;
  /** Without it, the price is the one of no country in particular. */
  country: string | null;
}

/** The rules, from a moment on. */
export interface RuleChange {
  changed_at: Date;
  rules: PriceRules;
}

/** Where the price of a market comes from. */
export interface PriceSource {
  /** The currency of the amounts that were typed. */
  currency: string;
  /** @param amount An amount that was typed. @returns What the market pays. */
  compute: (amount: number) => number;
}

/** What the rules depend on. */
export type PriceConfig = Pick<StoreConfig, "prices" | "regions" | "defaultRegion">;

/** @param config The store. @returns How it makes its prices. */
export function rulesOf(config: PriceConfig): PriceRules {
  return { main: mainCurrency(config), ...config.prices };
}

/**
 * Find where the price of a market comes from.
 *
 * @param rules How the store makes its prices.
 * @param market Who sees the price.
 * @returns The source; null when nothing says what the currency is worth.
 */
export function sourceOf(rules: PriceRules, { currency, country }: Market): PriceSource | null {
  const { main, method, rates, countries, roundTo: steps, takeOff } = rules;
  const isConverted = method === "converted" && currency !== main;
  const rate = isConverted ? rates[currency] : 1;
  if (!rate) return null;
  const factor = rate * ((country && countries[country]) || 1);
  const step = steps[currency];
  const compute = (amount: number) => {
    // What someone typed stays as it is, and what is free stays free.
    if (factor === 1 || amount === 0) return amount;
    const exact = amount * factor;
    if (!step) return roundMoney(exact, currency);
    const steps = Math.round(Number((exact / step).toPrecision(EXACT_DIGITS)));
    // At least one step: a small price never becomes free, or less.
    return roundMoney(Math.max(1, steps) * step - (takeOff[currency] ?? 0), currency);
  };
  return { currency: isConverted ? main : currency, compute };
}

/**
 * Write the history of a price as a market saw it: it changed when someone typed another one, and
 * when the rules changed.
 *
 * @param typed Every amount that was typed, with its currency.
 * @param rules Every change of the rules, the first one first.
 * @param market Who saw it.
 * @returns What it cost from each moment on.
 */
export function shownHistory(
  typed: readonly (PriceChange & { currency_code: string })[],
  rules: readonly RuleChange[],
  market: Market,
): PriceChange[] {
  const times = [...typed, ...rules].map(({ changed_at }) => changed_at.getTime());
  return [...new Set(times)]
    .toSorted((a, b) => a - b)
    .flatMap((time) => {
      const last = <Change extends { changed_at: Date }>(changes: readonly Change[]) =>
        changes
          .filter(({ changed_at }) => changed_at.getTime() <= time)
          .reduce<Change | null>(
            (found, one) => (found && found.changed_at > one.changed_at ? found : one),
            null,
          );
      const source = sourceOf(last(rules)?.rules ?? rules[0]!.rules, market);
      const price = source && last(typed.filter((one) => one.currency_code === source.currency));
      if (!price) return [];
      const { amount, on_sale } = price;
      return [{ changed_at: new Date(time), amount: source.compute(amount), on_sale }];
    });
}

/** Currencies Stripe counts without decimals. */
const WHOLE = new Set("bif clp djf gnf jpy kmf krw mga pyg rwf vnd vuv xaf xof xpf".split(" "));
/** Currencies Stripe counts with three decimals. */
const THOUSANDTH = new Set("bhd iqd jod kwd omr tnd".split(" "));
/** Currencies that Stripe counts with two decimals, and accepts only in whole units. */
const WHOLE_UNITS = new Set(["isk", "ugx"]);

/** @param currency A currency, in lower case. @returns How many of Stripe's units make one. */
export function stripeUnits(currency: string): number {
  if (WHOLE.has(currency)) return 1;
  return THOUSANDTH.has(currency) ? 1000 : 100;
}

/**
 * Write an amount in Stripe's smallest unit. It must be the amount that the server computes, or
 * Stripe refuses the payment.
 *
 * @param amount The amount.
 * @param currency Its currency, in lower case.
 * @returns The amount in the smallest unit.
 */
export function toMinorUnits(amount: number, currency: string): number {
  if (WHOLE_UNITS.has(currency)) return Math.round(amount) * 100;
  const units = stripeUnits(currency);
  // The third decimal must be zero.
  if (units === 1000) return Math.ceil(Math.round(amount * units) / 10) * 10;
  return Math.round(amount * units);
}

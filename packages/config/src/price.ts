/** The digits of a number that a computation keeps exact. */
const EXACT_DIGITS = 15;
/** The decimals of the currencies already asked for: finding them is slow. */
const known = new Map<string, number>();

/**
 * Tell how many decimals a currency has: two for the euro, none for the yen, three for the dinar
 * of Kuwait. The prices shown to customers follow the same source.
 *
 * @param currency Its ISO 4217 code, in any case.
 * @returns The number of decimals.
 * @throws {RangeError} If it is not a code of three letters.
 */
export function decimalsOf(currency: string): number {
  const code = currency.toUpperCase();
  let decimals = known.get(code);
  if (decimals === undefined) {
    const format = new Intl.NumberFormat("en", { style: "currency", currency: code });
    decimals = format.resolvedOptions().maximumFractionDigits!;
    known.set(code, decimals);
  }
  return decimals;
}

/**
 * Round a number.
 *
 * @param value The number.
 * @param decimals How many decimals to keep.
 * @returns The number, half rounded away from zero.
 */
export function roundTo(value: number, decimals: number): number {
  const unit = 10 ** decimals;
  // 10.075 is kept as 10.07499…: its last digits would send half a cent down.
  const exact = Number((Math.abs(value) * unit).toPrecision(EXACT_DIGITS));
  return (Math.sign(value) * Math.round(exact)) / unit;
}

/**
 * Round an amount to what its currency can pay.
 *
 * @param amount The amount.
 * @param currency Its currency code.
 * @returns The amount, half rounded away from zero.
 */
export function roundMoney(amount: number, currency: string): number {
  return roundTo(amount, decimalsOf(currency));
}

/**
 * Compute what a subscriber pays for one unit. The pages and the cart both use it, so that they
 * always show the same price.
 *
 * @param amount The price without a subscription.
 * @param currency Its currency code.
 * @param discountPercent The discount of the subscribers.
 * @returns The price, rounded.
 */
export function subscriptionPrice(
  amount: number,
  currency: string,
  discountPercent: number,
): number {
  return roundMoney((amount * (100 - discountPercent)) / 100, currency);
}

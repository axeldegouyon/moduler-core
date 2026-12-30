import { roundMoney } from "@moduler/sdk/browser";

/**
 * Compute what a subscriber pays for one unit.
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

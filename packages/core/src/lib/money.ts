/**
 * Write an amount for a customer.
 *
 * @param amount The amount.
 * @param currency Its currency code.
 * @param locale The customer's language.
 * @returns The text, for example `€21.90`.
 */
export function moneyText(amount: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);
}

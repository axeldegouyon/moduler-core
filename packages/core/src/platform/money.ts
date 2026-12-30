import type { RegionSetup } from "@moduler/contracts";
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

/** How a product is taxed. Each country says at which rate. */
export type VatClass = "NORMAL" | "REDUCED" | "ZERO";

/**
 * Find the VAT rate of a product.
 *
 * @param region The region that sells it.
 * @param country The country of the customer.
 * @param vatClass How the product is taxed.
 * @returns The rate, in percent. A country without a reduced rate uses its normal one.
 */
export function vatRateOf(
  { vatRates, reducedVatRates }: Pick<RegionSetup, "vatRates" | "reducedVatRates">,
  country: string,
  vatClass: VatClass,
): number {
  if (vatClass === "ZERO") return 0;
  const normal = vatRates[country] ?? 0;
  return vatClass === "REDUCED" ? (reducedVatRates[country] ?? normal) : normal;
}

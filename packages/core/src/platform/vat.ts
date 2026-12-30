import { roundMoney } from "@moduler/contracts";

/** What is paid at one VAT rate, in the currency of the document. */
export interface VatAmounts {
  /** In percent. */
  rate: number;
  net: number;
  vat: number;
}

/**
 * Split an amount that includes VAT.
 *
 * @param gross The amount, VAT included.
 * @param rate The rate, in percent.
 * @param currency The currency of the amount.
 * @returns The two parts, whose sum is exactly the amount.
 */
export function splitVat(gross: number, rate: number, currency: string): VatAmounts {
  const vat = roundMoney((gross * rate) / (100 + rate), currency);
  return { rate, net: roundMoney(gross - vat, currency), vat };
}

/**
 * Add lines up by rate.
 *
 * @param lines Amounts with VAT, each at one rate.
 * @param currency Their currency.
 * @returns One line per rate, lowest first; its VAT is rounded once, on the sum.
 */
export function vatByRate(
  lines: readonly { rate: number; gross: number }[],
  currency: string,
): VatAmounts[] {
  const totals = new Map<number, number>();
  for (const { rate, gross } of lines)
    totals.set(rate, roundMoney((totals.get(rate) ?? 0) + gross, currency));
  return [...totals]
    .sort(([a], [b]) => a - b)
    .map(([rate, gross]) => splitVat(gross, rate, currency));
}

/** @param line Amounts at one rate. @param currency Their currency. @returns The amount that includes VAT. */
const grossOf = ({ net, vat }: VatAmounts, currency: string) => roundMoney(net + vat, currency);

/**
 * Take back what credit notes already gave from the amounts of an invoice.
 *
 * @param invoiced The amounts of the invoice.
 * @param credited The amounts of its credit notes, all together.
 * @param currency The currency of the invoice.
 * @returns What is left at each rate.
 */
export function remainingVat(
  invoiced: readonly VatAmounts[],
  credited: readonly VatAmounts[],
  currency: string,
): VatAmounts[] {
  return invoiced.map(({ rate, net, vat }) => {
    const back = credited.filter((line) => line.rate === rate);
    return {
      rate,
      net: roundMoney(net - back.reduce((sum, line) => sum + line.net, 0), currency),
      vat: roundMoney(vat - back.reduce((sum, line) => sum + line.vat, 0), currency),
    };
  });
}

/**
 * Spread a refund over the rates of an invoice. A refund is an amount and not items, so each rate
 * gives back its share of what is left.
 *
 * @param amount What is refunded, VAT included.
 * @param remaining What the credit notes before left of the invoice.
 * @param currency The currency of the invoice.
 * @returns The amounts to credit, never more than what is left; empty when nothing is.
 */
export function spreadCredit(
  amount: number,
  remaining: readonly VatAmounts[],
  currency: string,
): VatAmounts[] {
  const lines = remaining.filter((line) => grossOf(line, currency) > 0);
  let left = roundMoney(
    lines.reduce((sum, line) => sum + grossOf(line, currency), 0),
    currency,
  );
  let due = Math.min(roundMoney(amount, currency), left);
  return lines.flatMap((line) => {
    const gross = grossOf(line, currency);
    const share = left > 0 ? roundMoney((due * gross) / left, currency) : 0;
    left = roundMoney(left - gross, currency);
    due = roundMoney(due - share, currency);
    if (share <= 0) return [];
    // The last credit takes what is left as it is, so that no cent of VAT stays behind.
    return [share === gross ? line : splitVat(share, line.rate, currency)];
  });
}

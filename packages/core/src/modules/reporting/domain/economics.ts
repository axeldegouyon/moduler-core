import { roundMoney, roundTo, type StoreConfig } from "@moduler/config";

interface ProductCosts {
  /** Average order value of the product, VAT excluded. */
  price: number;
  unitCost: number;
  shippingCost: number;
}

export interface ProductEconomics {
  price: number;
  cogs: number;
  paymentFees: number;
  returnAllowance: number;
  /** What is left to pay for advertising and profit. */
  contributionMargin: number;
  contributionMarginPercent: number;
  /** Null when the product loses money before any advertising. */
  breakEvenRoas: number | null;
  breakEvenCpa: number;
  targetRoas: number | null;
}

/**
 * Compute the contribution margin of a product and the ad performance it needs.
 *
 * @param costs The product's price and costs, VAT excluded.
 * @param settings The economics section of the store config.
 * @param currency The currency of the amounts.
 * @returns The figures, rounded.
 */
export function productEconomics(
  costs: ProductCosts,
  settings: StoreConfig["economics"],
  currency: string,
): ProductEconomics {
  const { price } = costs;
  const cogs = costs.unitCost + costs.shippingCost;
  const paymentFees = (price * settings.paymentFeePercent) / 100 + settings.paymentFeeFixed;
  const returnAllowance = (price * settings.returnAllowancePercent) / 100;
  const margin = price - cogs - paymentFees - returnAllowance;
  const roas = (left: number) => (left > 0 ? roundTo(price / left, 2) : null);
  return {
    price: roundMoney(price, currency),
    cogs: roundMoney(cogs, currency),
    paymentFees: roundMoney(paymentFees, currency),
    returnAllowance: roundMoney(returnAllowance, currency),
    contributionMargin: roundMoney(margin, currency),
    contributionMarginPercent: price > 0 ? roundTo((margin / price) * 100, 2) : 0,
    breakEvenRoas: roas(margin),
    breakEvenCpa: roundMoney(Math.max(margin, 0), currency),
    targetRoas: roas(margin - settings.targetProfitPerOrder),
  };
}

export interface DayTotals {
  day: string;
  /** VAT excluded, shipping included. */
  revenue: number;
  orders: number;
  cogs: number;
  shipping: number;
  refunds: number;
  adSpend: Partial<Record<string, number>>;
}

export interface DailyPnl extends DayTotals {
  paymentFees: number;
  totalAdSpend: number;
  /** Revenue divided by total ad spend; null without ad spend. */
  mer: number | null;
  contributionProfit: number;
}

/**
 * Compute the P&L of one day.
 *
 * @param totals The day's totals.
 * @param settings The economics section of the store config.
 * @param currency The currency of the amounts.
 * @returns The day's result, rounded.
 */
export function dailyPnl(
  totals: DayTotals,
  settings: StoreConfig["economics"],
  currency: string,
): DailyPnl {
  const paymentFees =
    (totals.revenue * settings.paymentFeePercent) / 100 + totals.orders * settings.paymentFeeFixed;
  const totalAdSpend = Object.values(totals.adSpend).reduce<number>(
    (sum, spend) => sum + (spend ?? 0),
    0,
  );
  return {
    ...totals,
    paymentFees: roundMoney(paymentFees, currency),
    totalAdSpend: roundMoney(totalAdSpend, currency),
    mer: totalAdSpend > 0 ? roundTo(totals.revenue / totalAdSpend, 2) : null,
    contributionProfit: roundMoney(
      totals.revenue - totals.cogs - totals.shipping - paymentFees - totals.refunds - totalAdSpend,
      currency,
    ),
  };
}

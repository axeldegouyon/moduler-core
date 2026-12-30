import { type Money, roundMoney } from "@moduler/sdk";
import type { PhysicalSettings } from "../settings.ts";

/** Prices a shipping method for the customer from what it costs at the supplier. */
export interface ShippingPricePolicy {
  /**
   * @param cost The supplier's cost.
   * @param cartTotal The value of the cart's items, in the same currency.
   * @returns The price, to which the rules of the VAT then apply.
   */
  price(cost: Money, cartTotal: number): Money;
}

/** Charges the supplier's cost. */
class PassThroughPolicy implements ShippingPricePolicy {
  /** @inheritdoc */
  price(cost: Money): Money {
    return cost;
  }
}

/** Adds a percentage and a fixed amount to the supplier's cost. */
class MarkupPolicy implements ShippingPricePolicy {
  private readonly percent: number;
  private readonly fixed: number;

  /**
   * @param percent The percentage added to the cost.
   * @param fixed The amount added after the percentage.
   */
  constructor(percent: number, fixed: number) {
    this.percent = percent;
    this.fixed = fixed;
  }

  /** @inheritdoc */
  price(cost: Money): Money {
    return { ...cost, amount: cost.amount * (1 + this.percent / 100) + this.fixed };
  }
}

/** Charges the same amount whatever the cost. */
class FlatPolicy implements ShippingPricePolicy {
  private readonly amount: number;

  /** @param amount The amount charged. */
  constructor(amount: number) {
    this.amount = amount;
  }

  /** @inheritdoc */
  price(cost: Money): Money {
    return { ...cost, amount: this.amount };
  }
}

/**
 * Makes shipping free from a cart total, and defers to another policy below it, whose price it
 * rounds to what the currency can pay.
 */
class FreeOverThresholdPolicy implements ShippingPricePolicy {
  private readonly inner: ShippingPricePolicy;
  private readonly thresholds: Readonly<Record<string, number>>;

  /**
   * @param inner The policy that applies below the threshold.
   * @param thresholds The threshold of each currency.
   */
  constructor(inner: ShippingPricePolicy, thresholds: Readonly<Record<string, number>>) {
    this.inner = inner;
    this.thresholds = thresholds;
  }

  /** @inheritdoc */
  price(cost: Money, cartTotal: number): Money {
    const threshold = this.thresholds[cost.currencyCode];
    if (threshold !== undefined && cartTotal >= threshold) return { ...cost, amount: 0 };
    const { amount, currencyCode } = this.inner.price(cost, cartTotal);
    return { amount: roundMoney(amount, currencyCode), currencyCode };
  }
}

/**
 * Build the policy a store configured.
 *
 * @param settings The price of the delivery, and the totals from which it is free.
 * @returns The policy, with the free-shipping threshold applied on top.
 */
export function createShippingPricePolicy({
  price,
  freeOver,
}: Pick<PhysicalSettings, "price" | "freeOver">): ShippingPricePolicy {
  const base =
    price.type === "flat"
      ? new FlatPolicy(price.amount)
      : price.type === "markup"
        ? new MarkupPolicy(price.percent, price.fixed)
        : new PassThroughPolicy();
  return new FreeOverThresholdPolicy(base, freeOver);
}

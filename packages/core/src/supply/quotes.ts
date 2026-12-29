import type { StoreConfig } from "@moduler/config";
import { dayIn } from "../platform/day.js";
import { anyOf, type Db } from "../platform/database.js";
import { type DateRange, estimateDelivery } from "./estimate.js";
import { OWN } from "./gateways.js";
import { createShippingPricePolicy, type ShippingPricePolicy } from "./price-policy.js";

/** What has to be shipped. */
export interface Parcel {
  countryCode: string;
  currencyCode: string;
  /** Weight of the items, without the packaging. */
  weightG: number;
  /** What the items cost, from which the shipping may be free. */
  total: number;
}

/** A way to ship a parcel. */
export interface ShippingQuote {
  methodId: string;
  methodCode: string;
  name: string;
  /** What the customer pays, VAT included. */
  price: number;
  currencyCode: string;
  /** What the supplier asks. */
  cost: number;
  estimate: DateRange;
}

/** Finds how a parcel can be shipped, at what price and when it arrives. */
export class ShippingQuotes {
  readonly #policy: ShippingPricePolicy;
  /** A store that ships by itself writes the price that the customer pays. */
  readonly #ownPolicy: ShippingPricePolicy;

  /** @param deps The database, and what the store asks for the shipping. */
  constructor(
    private readonly deps: { db: Db; config: Pick<StoreConfig, "shipping" | "identity"> },
  ) {
    const { shipping } = deps.config;
    this.#policy = createShippingPricePolicy(shipping);
    this.#ownPolicy = createShippingPricePolicy({ ...shipping, price: { type: "pass_through" } });
  }

  /**
   * List the ways to ship a parcel, the cheapest first.
   *
   * @param parcel What has to be shipped.
   * @param db A transaction, if there is one.
   * @param now The moment of the order.
   * @returns The quotes.
   */
  async available(
    parcel: Parcel,
    db: Db = this.deps.db,
    now: Date = new Date(),
  ): Promise<ShippingQuote[]> {
    const { shipping, identity } = this.deps.config;
    const weight = parcel.weightG + shipping.packagingAllowanceG;
    const today = dayIn(identity.timeZone, now);
    const rates = await this.#rates(db)
      .where("rate.country_code", "=", parcel.countryCode)
      .where("rate.currency_code", "=", parcel.currencyCode)
      .where("rate.weight_from_g", "<=", weight)
      .where("rate.weight_to_g", ">", weight)
      .execute();
    return rates
      .map((rate): ShippingQuote => {
        const policy = rate.adapter_key === OWN ? this.#ownPolicy : this.#policy;
        const price = policy.price(
          { amount: rate.cost_amount, currencyCode: rate.currency_code },
          parcel.total,
        );
        return {
          methodId: rate.method_id,
          methodCode: rate.code,
          name: rate.name,
          price: price.amount,
          currencyCode: rate.currency_code,
          cost: rate.cost_amount,
          estimate: estimateDelivery(today, {
            handlingDays: { min: rate.handling_days_min, max: rate.handling_days_max },
            transitDays: { min: rate.transit_days_min, max: rate.transit_days_max },
          }),
        };
      })
      .sort((a, b) => a.price - b.price);
  }

  /**
   * Estimate what shipping costs on average, for the margins.
   *
   * @param countryCodes Where the store sells.
   * @param currencyCode The currency.
   * @returns Gives the average of the cheapest cost to each country, for a weight.
   */
  async averageCosts(
    countryCodes: string[],
    currencyCode: string,
  ): Promise<(weightG: number) => number> {
    const rates = await this.#rates(this.deps.db)
      .where("rate.country_code", "=", anyOf(countryCodes))
      .where("rate.currency_code", "=", currencyCode)
      .execute();
    return (weightG) => {
      const weight = weightG + this.deps.config.shipping.packagingAllowanceG;
      const cheapest = new Map<string, number>();
      for (const rate of rates) {
        if (weight < rate.weight_from_g || weight >= rate.weight_to_g) continue;
        const known = cheapest.get(rate.country_code) ?? Infinity;
        cheapest.set(rate.country_code, Math.min(known, rate.cost_amount));
      }
      const costs = [...cheapest.values()];
      return costs.length > 0 ? costs.reduce((sum, cost) => sum + cost, 0) / costs.length : 0;
    };
  }

  /** @returns Whether the store knows how its supplier ships. */
  async areKnown(): Promise<boolean> {
    return (await this.#rates(this.deps.db).limit(1).executeTakeFirst()) !== undefined;
  }

  /** @param db The database. @returns The rates of what the store offers now. */
  #rates(db: Db) {
    return db
      .selectFrom("shipping_rate as rate")
      .innerJoin("shipping_method as method", "method.id", "rate.shipping_method_id")
      .innerJoin("supplier", "supplier.id", "method.supplier_id")
      .selectAll("rate")
      .select(["method.id as method_id", "method.code", "method.name", "supplier.adapter_key"])
      .where("method.is_active", "=", true)
      .where("supplier.is_active", "=", true)
      .where("supplier.deleted_at", "is", null);
  }
}

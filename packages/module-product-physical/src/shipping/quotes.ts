import { anyOf, dayIn, type DeliveryOption, type DeliveryRequest, sql } from "@moduler/sdk/feature";
import type { StoreConfig } from "@moduler/sdk";
import type { PhysicalSettings } from "../settings.ts";
import { OWN } from "../supply/gateways.ts";
import type { PhysicalDb as Db } from "../tables.ts";
import { estimateDelivery } from "./estimate.ts";
import { createShippingPricePolicy, type ShippingPricePolicy } from "./price-policy.ts";

/** A rate that fits a parcel. */
interface FittingRate {
  method_id: string;
  code: string;
  name: string;
  adapter_key: string;
  cost_amount: number;
  handling_days_min: number;
  handling_days_max: number;
  transit_days_min: number;
  transit_days_max: number;
}

interface Dependencies {
  settings: PhysicalSettings;
  config: Pick<StoreConfig, "identity">;
}

/**
 * Write what variants weigh: a bundle without a weight of its own weighs what it holds.
 *
 * @param variant The SQL of the id of a variant, whose row the query has.
 * @returns The SQL of its weight; null when it is not known.
 */
export const weightOf = (variant: ReturnType<typeof sql.ref>) => sql<number | null>`coalesce(
  (select own.weight_g from ${sql.table("variant_weight")} own where own.variant_id = ${variant}),
  (select sum(part.weight_g * held.quantity) from variant_component held
    join ${sql.table("variant_weight")} part on part.variant_id = held.component_id
    where held.variant_id = ${variant}))`;

/** Finds how a cart can be shipped, at what price and when it arrives. */
export class ShippingQuotes {
  private readonly deps: Dependencies;
  readonly #policy: ShippingPricePolicy;
  /** A store that ships by itself writes the price that the customer pays. */
  readonly #ownPolicy: ShippingPricePolicy;

  /** @param deps What the store asks for the shipping, and its clock. */
  constructor(deps: Dependencies) {
    this.deps = deps;
    this.#policy = createShippingPricePolicy(deps.settings);
    this.#ownPolicy = createShippingPricePolicy({
      ...deps.settings,
      price: { type: "pass_through" },
    });
  }

  /**
   * List the ways to ship a cart, the cheapest first. One query does it: every page of the checkout
   * asks for them.
   *
   * @param db The database.
   * @param request What has to be delivered.
   * @returns The ways.
   */
  async available(
    db: Db,
    { countryCode, currencyCode, now, total, lines }: DeliveryRequest,
  ): Promise<DeliveryOption[]> {
    const { settings, config } = this.deps;
    const content = lines.map(({ variant_id, quantity }) => ({ variant_id, quantity }));
    const { rows } = await sql<FittingRate>`
      with parcel as (
        select coalesce(sum(${weightOf(sql.ref("line.variant_id"))} * line.quantity), 0)
          + ${settings.packagingAllowanceG}::integer as weight
        from jsonb_to_recordset(${JSON.stringify(content)}::jsonb)
          as line(variant_id text, quantity integer)
      )
      select method.id as method_id, method.code, method.name, supplier.adapter_key,
        rate.cost_amount, rate.handling_days_min, rate.handling_days_max,
        rate.transit_days_min, rate.transit_days_max
      from ${sql.table("shipping_rate")} rate
      join parcel on rate.weight_from_g <= parcel.weight and rate.weight_to_g > parcel.weight
      join ${sql.table("shipping_method")} method on method.id = rate.shipping_method_id
      join ${sql.table("supplier")} supplier on supplier.id = method.supplier_id
      where rate.country_code = ${countryCode} and rate.currency_code = ${currencyCode}
        and method.is_active and supplier.is_active and supplier.deleted_at is null`.execute(db);
    const today = dayIn(config.identity.timeZone, now);
    return rows
      .map((rate): DeliveryOption => {
        const policy = rate.adapter_key === OWN ? this.#ownPolicy : this.#policy;
        const cost = { amount: rate.cost_amount, currencyCode };
        return {
          ...{ methodId: rate.method_id, methodCode: rate.code, name: rate.name },
          ...{ price: policy.price(cost, total).amount, currencyCode, cost: rate.cost_amount },
          estimate: estimateDelivery(today, {
            handlingDays: { min: rate.handling_days_min, max: rate.handling_days_max },
            transitDays: { min: rate.transit_days_min, max: rate.transit_days_max },
          }),
        };
      })
      .sort((a, b) => a.price - b.price);
  }

  /**
   * Estimate what the products cost to buy, and to ship on average.
   *
   * @param db The database.
   * @param about The currency, and where the store sells.
   * @returns The costs of one unit, by variant. One whose cost is not known is left out.
   */
  async costs(
    db: Db,
    { currency, countries }: { currency: string; countries: readonly string[] },
  ): Promise<Map<string, { unit: number; delivery: number }>> {
    const [{ rows: variants }, { rows: rates }] = await Promise.all([
      sql<{ id: string; unit: number; weight: number | null }>`
        with part as (
          select variant.id, coalesce(held.component_id, variant.id) as part_id,
            coalesce(held.quantity, 1) as quantity
          from variant left join variant_component held on held.variant_id = variant.id
          where variant.deleted_at is null
        ), cost as (
          select sold.variant_id, sold.unit_cost
          from ${sql.table("supplier_product")} sold
          join ${sql.table("supplier")} supplier on supplier.id = sold.supplier_id
          where supplier.is_active and supplier.deleted_at is null and sold.unit_cost > 0
            and sold.currency_code = ${currency}
        ), known as (
          select part.id, sum(cost.unit_cost * part.quantity) as unit
          from part left join cost on cost.variant_id = part.part_id
          group by part.id having count(cost.variant_id) = count(*)
        )
        select known.id, known.unit, ${weightOf(sql.ref("known.id"))} as weight from known`.execute(
        db,
      ),
      sql<{ country_code: string; weight_from_g: number; weight_to_g: number; cost: number }>`
        select rate.country_code, rate.weight_from_g, rate.weight_to_g,
          min(rate.cost_amount) as cost
        from ${sql.table("shipping_rate")} rate
        join ${sql.table("shipping_method")} method on method.id = rate.shipping_method_id
        join ${sql.table("supplier")} supplier on supplier.id = method.supplier_id
        where method.is_active and supplier.is_active and supplier.deleted_at is null
          and rate.currency_code = ${currency} and rate.country_code = ${anyOf(countries)}
        group by rate.country_code, rate.weight_from_g, rate.weight_to_g`.execute(db),
    ]);
    return new Map(
      variants.map(({ id, unit, weight }) => {
        const packed = (weight ?? 0) + this.deps.settings.packagingAllowanceG;
        return [id, { unit, delivery: averageCost(rates, packed) }];
      }),
    );
  }

  /** @param db The database. @returns Whether the store knows how its supplier ships. */
  async areKnown(db: Db): Promise<boolean> {
    const rate = await db
      .selectFrom("shipping_rate as rate")
      .innerJoin("shipping_method as method", "method.id", "rate.shipping_method_id")
      .innerJoin("supplier", "supplier.id", "method.supplier_id")
      .select("rate.id")
      .where("method.is_active", "=", true)
      .where("supplier.is_active", "=", true)
      .where("supplier.deleted_at", "is", null)
      .limit(1)
      .executeTakeFirst();
    return rate !== undefined;
  }
}

/** @param rates What each country costs, by weight. @param weight A parcel. @returns The average of the cheapest rate of each country. */
function averageCost(
  rates: readonly {
    country_code: string;
    weight_from_g: number;
    weight_to_g: number;
    cost: number;
  }[],
  weight: number,
): number {
  const cheapest = new Map<string, number>();
  for (const { country_code: country, weight_from_g, weight_to_g, cost } of rates) {
    if (weight < weight_from_g || weight >= weight_to_g) continue;
    cheapest.set(country, Math.min(cheapest.get(country) ?? Infinity, cost));
  }
  const costs = [...cheapest.values()];
  return costs.length > 0 ? costs.reduce((sum, cost) => sum + cost, 0) / costs.length : 0;
}

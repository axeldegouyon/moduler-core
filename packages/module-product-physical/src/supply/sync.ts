import {
  anyOf,
  type FeatureContext,
  invalid,
  json,
  newId,
  notFound,
  type OwnAlerts,
  type OwnChanges,
  sql,
} from "@moduler/sdk/feature";
import type { ShippingRateSpec } from "@moduler/sdk/service";
import type { PhysicalSettings } from "../settings.ts";
import type { Stock } from "../stock/stock.ts";
import type { PhysicalDb as Db, PhysicalTables } from "../tables.ts";
import { hasOwnRates } from "./gateways.ts";
import { linkSupplierProducts } from "./products.ts";
import type { ShippingMethodRecord } from "./records.ts";
import type { Suppliers } from "./suppliers.ts";

/** A rate that changed a lot. */
interface RateChange {
  method: string;
  country: string;
  weight_from_g: number;
  previous: number;
  cost: number;
  percent: number;
}

/** What a product is at a supplier, as an operator writes it. */
export interface SupplierProductRow {
  sku: string;
  supplier_sku: string;
  unit_cost: number;
  currency_code: string;
  /** Null when nobody counts it. It only counts for the supplier that ships now. */
  stock: number | null;
}

interface Dependencies {
  db: Db;
  changes: OwnChanges<PhysicalTables>;
  suppliers: Pick<Suppliers, "get" | "gateway">;
  stock: Pick<Stock, "set" | "mainPlace">;
  alerts: OwnAlerts;
  hooks: FeatureContext<unknown, PhysicalTables>["hooks"];
  settings: Pick<PhysicalSettings, "rateChangeAlertPercent">;
}

/** The rates that an alert names. */
const MAX_NAMED = 10;

/** Copies the rates, the costs and the stock of the suppliers: the checkout never waits for them. */
export class SupplierSync {
  private readonly deps: Dependencies;

  /** @param deps The suppliers, the stock and the alerts. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /**
   * Copy how a supplier ships, and at what price.
   *
   * @param id The supplier; the active one when it is missing.
   * @returns How many methods and rates it has.
   * @throws {StoreError} If it has none: the ones before stay.
   */
  async rates(id?: string): Promise<{ methods: number; rates: number }> {
    const { suppliers, changes, alerts } = this.deps;
    const supplier = await suppliers.get(id);
    const gateway = suppliers.gateway(supplier);
    const [methods, rates] = await Promise.all([
      gateway.listShippingMethods(),
      gateway.fetchShippingRates(),
    ]);
    if (methods.length === 0 || rates.length === 0) {
      throw invalid("The supplier gave no shipping rate: those before are kept");
    }
    await changes.run(async (db) => {
      const ids = await this.#saveMethods(db, supplier.id, methods);
      const changed = await this.#replaceRates(db, ids, rates);
      // Whoever wrote the prices of the store knows that they changed.
      if (changed.length === 0 || hasOwnRates(supplier)) return;
      const texts = changed
        .slice(0, MAX_NAMED)
        .map(
          (rate) =>
            `${rate.method} ${rate.country} ≥ ${rate.weight_from_g} g: ${rate.previous} → ${rate.cost} (${rate.percent} %)`,
        );
      await alerts.raise("ratesChanged", { changes: texts.join("; ") }, db);
    });
    return { methods: methods.length, rates: rates.length };
  }

  /**
   * Copy the costs and the stock of a supplier.
   *
   * @param id The supplier; the active one when it is missing.
   * @returns How many products were read.
   */
  async catalog(id?: string): Promise<number> {
    const { db, changes, suppliers, hooks } = this.deps;
    const supplier = await suppliers.get(id);
    const gateway = suppliers.gateway(supplier);
    if (!gateway.capabilities().catalog) return 0;
    const [catalog, sold] = await Promise.all([
      gateway.fetchCatalog(),
      db
        .selectFrom("supplier_product")
        .selectAll()
        .where("supplier_id", "=", supplier.id)
        .execute(),
    ]);
    if (sold.length === 0) return 0;
    const bySku = new Map(catalog.map((item) => [item.supplierSku, item]));
    const costs = sold.flatMap(({ id: product_id, supplier_sku, unit_cost, currency_code }) => {
      const cost = bySku.get(supplier_sku)?.unitCost;
      const isSame = cost?.amount === unit_cost && cost.currencyCode === currency_code;
      return cost && !isSame
        ? [{ id: product_id, unit_cost: cost.amount, currency_code: cost.currencyCode }]
        : [];
    });
    await changes.run(async (transaction) => {
      await sql`
        update ${sql.table("supplier_product")} sold set unit_cost = given.unit_cost,
          currency_code = given.currency_code
        from jsonb_to_recordset(${json(costs)}::jsonb)
          as given(id text, unit_cost numeric, currency_code text)
        where sold.id = given.id`.execute(transaction);
      await transaction
        .updateTable("supplier_product")
        .set({ synced_at: new Date() })
        .where("supplier_id", "=", supplier.id)
        .execute();
      if (!supplier.is_active) return;
      await this.#setStock(
        transaction,
        sold.map(({ variant_id, supplier_sku }) => {
          const item = bySku.get(supplier_sku);
          // What the supplier does not list any more cannot be shipped.
          return { variant_id, stock: item ? (item.stock ?? null) : 0 };
        }),
      );
      const changed = new Set(costs.map((cost) => cost.id));
      const variantIds = sold.flatMap((row) => (changed.has(row.id) ? [row.variant_id] : []));
      if (variantIds.length > 0) await hooks.call("costs.changed", transaction, { variantIds });
    });
    return sold.length;
  }

  /**
   * Say what products are at a supplier.
   *
   * @param rows The products, by SKU.
   * @param id The supplier; the active one when it is missing.
   * @throws {StoreError} If a SKU is unknown: nothing is then saved.
   */
  async saveProducts(rows: readonly SupplierProductRow[], id?: string): Promise<void> {
    const { db, changes, suppliers, hooks } = this.deps;
    const supplier = await suppliers.get(id);
    const known = await db
      .selectFrom("variant")
      .select(["id", "sku"])
      .where("sku", "=", anyOf(rows.map(({ sku }) => sku)))
      .where("deleted_at", "is", null)
      .execute();
    const ids = new Map(known.map((variant) => [variant.sku, variant.id]));
    const unknown = rows.filter(({ sku }) => !ids.has(sku)).map(({ sku }) => sku);
    if (unknown.length > 0) throw notFound(`Unknown SKUs: ${unknown.join(", ")}`);
    // The last one wins when a file names a product twice.
    const latest = [...new Map(rows.map((row) => [ids.get(row.sku)!, row])).entries()];
    await changes.run(async (transaction) => {
      await linkSupplierProducts(
        transaction,
        latest.map(([variant_id, { supplier_sku, unit_cost, currency_code }]) => ({
          ...{ supplier_id: supplier.id, variant_id, supplier_sku, unit_cost, currency_code },
        })),
      );
      if (!supplier.is_active) return;
      await this.#setStock(
        transaction,
        latest.map(([variant_id, { stock }]) => ({ variant_id, stock })),
      );
      await hooks.call("costs.changed", transaction, { variantIds: [...ids.values()] });
    });
  }

  /**
   * Write what a supplier has. It has already counted the orders that were sent to it, and that
   * the store still keeps units for.
   *
   * @param db The transaction.
   * @param rows The units; null when nobody counts them.
   */
  async #setStock(
    db: Db,
    rows: readonly { variant_id: string; stock: number | null }[],
  ): Promise<void> {
    const { stock } = this.deps;
    const known = rows.filter((row) => row.stock !== null);
    if (known.length === 0) return;
    const location_id = await stock.mainPlace(db);
    const { rows: sent } = await sql<{ variant_id: string; units: number }>`
      select kept.variant_id, sum(kept.quantity)::int as units
      from ${sql.table("stock_reservation")} kept
      join order_line line on line.id = kept.order_line_id
      join ${sql.table("supplier_order")} sent on sent.order_id = line.order_id
      where kept.variant_id = ${anyOf(known.map(({ variant_id }) => variant_id))}
        and sent.handoff_status = 'SUBMITTED'
      group by kept.variant_id`.execute(db);
    const units = new Map(sent.map((row) => [row.variant_id, row.units]));
    await stock.set(
      known.map(({ variant_id, stock: left }) => ({
        ...{ variant_id, location_id, on_hand: left! + (units.get(variant_id) ?? 0) },
      })),
      db,
    );
  }

  /** @param db The transaction. @param supplierId The supplier. @param methods How it ships. @returns The ids, by code. */
  async #saveMethods(
    db: Db,
    supplierId: string,
    methods: readonly Pick<ShippingMethodRecord, "code" | "name">[],
  ): Promise<Map<string, string>> {
    const saved = await db
      .insertInto("shipping_method")
      .values(
        methods.map(({ code, name }) => ({
          ...{ id: newId("method"), supplier_id: supplierId, code, name, is_active: true },
        })),
      )
      .onConflict((key) =>
        key
          .columns(["supplier_id", "code"])
          .doUpdateSet({ name: sql`excluded.name`, is_active: true }),
      )
      .returning(["id", "code"])
      .execute();
    // The orders that chose a method keep it, even when the supplier has stopped offering it.
    await db
      .updateTable("shipping_method")
      .set({ is_active: false })
      .where("supplier_id", "=", supplierId)
      .where("id", "!=", sql<string>`all(${saved.map(({ id }) => id)}::text[])`)
      .execute();
    return new Map(saved.map(({ id, code }) => [code, id]));
  }

  /** @param db The transaction. @param methods The ids of the methods, by code. @param rates What they cost. @returns The rates that changed a lot. */
  async #replaceRates(
    db: Db,
    methods: ReadonlyMap<string, string>,
    rates: readonly ShippingRateSpec[],
  ): Promise<RateChange[]> {
    const synced_at = new Date();
    const rows = rates.map((rate) => {
      const shipping_method_id = methods.get(rate.methodCode);
      if (!shipping_method_id) {
        throw invalid(`A shipping rate names the unknown method ${rate.methodCode}`);
      }
      return {
        ...{ id: newId("rate"), shipping_method_id, synced_at },
        ...{ country_code: rate.countryCode, weight_from_g: rate.weightFromG },
        ...{ weight_to_g: rate.weightToG, cost_amount: rate.cost.amount },
        ...{ currency_code: rate.cost.currencyCode, handling_days_min: rate.handlingDays.min },
        ...{ handling_days_max: rate.handlingDays.max, transit_days_min: rate.transitDays.min },
        transit_days_max: rate.transitDays.max,
      };
    });
    const before = await db
      .deleteFrom("shipping_rate")
      .where("shipping_method_id", "=", anyOf(methods.values()))
      .returning(["shipping_method_id", "country_code", "weight_from_g", "cost_amount"])
      .execute();
    await sql`
      insert into ${sql.table("shipping_rate")}
      select * from jsonb_populate_recordset(
        null::${sql.table("shipping_rate")}, ${json(rows)}::jsonb)`.execute(db);
    const keyOf = (
      rate: Pick<(typeof before)[number], "country_code" | "weight_from_g"> & {
        shipping_method_id: string;
      },
    ) => `${rate.shipping_method_id}|${rate.country_code}|${rate.weight_from_g}`;
    const known = new Map(before.map((rate) => [keyOf(rate), rate.cost_amount]));
    const codes = new Map([...methods].map(([code, id]) => [id, code]));
    return rows.flatMap((rate): RateChange[] => {
      const previous = known.get(keyOf(rate)) ?? 0;
      if (previous <= 0) return [];
      const percent = ((rate.cost_amount - previous) / previous) * 100;
      if (Math.abs(percent) <= this.deps.settings.rateChangeAlertPercent) return [];
      return [
        {
          ...{ method: codes.get(rate.shipping_method_id)!, country: rate.country_code },
          ...{ weight_from_g: rate.weight_from_g, previous, cost: rate.cost_amount },
          percent: Math.round(percent * 10) / 10,
        },
      ];
    });
  }
}

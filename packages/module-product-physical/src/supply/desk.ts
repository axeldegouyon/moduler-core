import { invalid, json, newId, notAllowed, sql } from "@moduler/sdk/feature";
import type { StoreConfig } from "@moduler/sdk";
import { type OwnRates, ownRatesProblems, ownRatesSchema } from "../shipping/own-rates.ts";
import type { PhysicalDb as Db } from "../tables.ts";
import { type ConnectorView, hasOwnRates, OWN, type SupplierGateways } from "./gateways.ts";
import type { SupplierRecord } from "./records.ts";
import type { Suppliers } from "./suppliers.ts";
import type { SupplierSync } from "./sync.ts";

/** What an operator says of a supplier. */
export interface SupplierInput {
  name: string;
  ship_from_country: string;
  settings: Record<string, unknown>;
  /** The new keys only, by name; an empty one takes the key away. */
  secrets: Record<string, string>;
}

/** A supplier, without the values of its keys. */
export type SupplierView = Omit<SupplierRecord, "secrets"> & {
  known_secrets: string[];
  missing_secrets: string[];
};

interface Dependencies {
  db: Db;
  gateways: Pick<
    SupplierGateways,
    "list" | "check" | "changeSecrets" | "knownSecrets" | "missingSecrets"
  >;
  suppliers: Pick<Suppliers, "list" | "get" | "active" | "own" | "lastExternal" | "activate">;
  sync: Pick<SupplierSync, "rates" | "catalog">;
  config: Pick<StoreConfig, "regions">;
}

/** The products that a message names. */
const MAX_NAMED = 10;

/** Where the operators choose who ships the orders. */
export class SupplierDesk {
  private readonly deps: Dependencies;

  /** @param deps The suppliers and what talks to them. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /** @returns The external suppliers, the active one first, and the ways to reach another. */
  async list(): Promise<{
    is_external: boolean;
    suppliers: SupplierView[];
    connectors: ConnectorView[];
  }> {
    const { suppliers, gateways } = this.deps;
    const all = await suppliers.list();
    return {
      is_external: !all.some(({ is_active, adapter_key }) => is_active && adapter_key === OWN),
      suppliers: all
        .filter(({ adapter_key }) => adapter_key !== OWN)
        .map((supplier) => this.#view(supplier))
        .sort((a, b) => Number(b.is_active) - Number(a.is_active)),
      connectors: gateways.list(),
    };
  }

  /** @param id A supplier; the active one when it is missing. @returns It, with what it sells and how it ships. */
  async read(id?: string) {
    const { db, suppliers } = this.deps;
    const supplier = await suppliers.get(id);
    const [products, methods, rates] = await Promise.all([
      db
        .selectFrom("supplier_product as sold")
        .innerJoin("variant", "variant.id", "sold.variant_id")
        .selectAll("sold")
        .select("variant.sku")
        .where("sold.supplier_id", "=", supplier.id)
        .where("variant.deleted_at", "is", null)
        .orderBy("sold.supplier_sku")
        .execute(),
      db
        .selectFrom("shipping_method")
        .selectAll()
        .where("supplier_id", "=", supplier.id)
        .orderBy("code")
        .execute(),
      db
        .selectFrom("shipping_rate as rate")
        .innerJoin("shipping_method as method", "method.id", "rate.shipping_method_id")
        .selectAll("rate")
        .where("method.supplier_id", "=", supplier.id)
        .orderBy(["rate.country_code", "rate.weight_from_g"])
        .execute(),
    ]);
    return {
      ...{ ...this.#view(supplier), products },
      shipping_methods: methods.map((method) => ({
        ...method,
        rates: rates.filter(({ shipping_method_id }) => shipping_method_id === method.id),
      })),
    };
  }

  /** @param input A new supplier. It ships nothing before it is activated. @returns It. */
  async create({ adapter_key: key, ...input }: SupplierInput & { adapter_key: string }) {
    const { db, gateways } = this.deps;
    const supplier = await db
      .insertInto("supplier")
      .values({
        ...{ id: newId("sup"), adapter_key: key, name: input.name },
        ship_from_country: input.ship_from_country,
        settings: json(gateways.check(key, input.settings)),
        secrets: gateways.changeSecrets(key, null, input.secrets),
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    return this.#view(supplier);
  }

  /** @param id A supplier. @param input What an operator says of it. @returns It. */
  async update(id: string, input: SupplierInput): Promise<SupplierView> {
    const { db, gateways, suppliers } = this.deps;
    const known = await suppliers.get(id);
    const { adapter_key: key } = known;
    const supplier = await db
      .updateTable("supplier")
      .set({
        ...{ name: input.name, ship_from_country: input.ship_from_country },
        // The shipping prices of the store are changed on their own page.
        ...(!hasOwnRates(known) && { settings: json(gateways.check(key, input.settings)) }),
        secrets: gateways.changeSecrets(key, known.secrets, input.secrets),
        updated_at: new Date(),
      })
      .where("id", "=", id)
      .returningAll()
      .executeTakeFirstOrThrow();
    return this.#view(supplier);
  }

  /** @param id The supplier that ships the orders from now on. */
  async activate(id: string): Promise<void> {
    const supplier = await this.deps.suppliers.get(id);
    if (supplier.is_active) return;
    this.#assertHasKeys(supplier);
    await this.#assertHasProducts(id);
    await this.#giveOrders(supplier);
  }

  /** @param isExternal Whether a supplier ships the orders, rather than the store itself. */
  async setExternal(isExternal: boolean): Promise<void> {
    const { suppliers, db } = this.deps;
    const current = await suppliers.active();
    const next = await (isExternal ? suppliers.lastExternal() : suppliers.own());
    if (current.id === next.id) return;
    this.#assertHasKeys(next);
    if (!isExternal) await copyCosts(db, current.id, next.id);
    await this.#giveOrders(next);
  }

  /** @param id A supplier; the active one when it is missing. @returns The prices that the operators write for it; null when it gives its own. */
  async rates(id?: string) {
    const supplier = await this.deps.suppliers.get(id);
    if (!hasOwnRates(supplier)) return null;
    return {
      ...ownRatesSchema.parse(supplier.settings),
      ...{ supplier_id: supplier.id, supplier: supplier.name },
    };
  }

  /** @param id A supplier. @param rates The shipping prices, which the checkout uses at once. */
  async saveRates(id: string, rates: OwnRates): Promise<void> {
    const { db, sync, suppliers, config } = this.deps;
    const supplier = await suppliers.get(id);
    const problems = hasOwnRates(supplier)
      ? ownRatesProblems(rates, config.regions)
      : ["This supplier gives its own shipping prices"];
    if (problems.length > 0) throw invalid(problems.join("; "));
    await db
      .updateTable("supplier")
      .set({ settings: json(rates), updated_at: new Date() })
      .where("id", "=", id)
      .execute();
    await sync.rates(id);
  }

  /** @param supplier Who ships from now on. The store sells what it has, once it said how it ships. */
  async #giveOrders({ id, adapter_key }: SupplierRecord): Promise<void> {
    const { sync, suppliers } = this.deps;
    // It stops here if the supplier does not answer: the orders stay with the one before.
    await sync.rates(id);
    await suppliers.activate(id);
    // A store that ships itself counts its stock in the admin.
    if (adapter_key !== OWN) await sync.catalog(id);
  }

  /** @param supplier A supplier. @throws {StoreError} If it lacks a key. */
  #assertHasKeys(supplier: SupplierRecord): void {
    const missing = this.deps.gateways.missingSecrets(supplier);
    if (missing.length === 0) return;
    throw notAllowed(`Add the keys of this supplier first: ${missing.join(", ")}`);
  }

  /** @param id A supplier. @throws {StoreError} If it lacks something that the active one ships. */
  async #assertHasProducts(id: string): Promise<void> {
    const { rows } = await sql<{ supplier_sku: string }>`
      select sold.supplier_sku from ${sql.table("supplier_product")} sold
      join ${sql.table("supplier")} supplier on supplier.id = sold.supplier_id
      join variant on variant.id = sold.variant_id
      where supplier.is_active and supplier.deleted_at is null and variant.deleted_at is null
        and not exists (
          select from ${sql.table("supplier_product")} other
          where other.supplier_id = ${id} and other.variant_id = sold.variant_id)
      order by sold.supplier_sku`.execute(this.deps.db);
    if (rows.length === 0) return;
    const names = rows.slice(0, MAX_NAMED).map(({ supplier_sku }) => supplier_sku);
    const more = rows.length > MAX_NAMED ? `, and ${rows.length - MAX_NAMED} more` : "";
    throw notAllowed(
      `Map these products to this supplier first (SKU at the current one): ${names.join(", ")}${more}`,
    );
  }

  /** @param supplier A supplier. @returns What the admin shows of it. */
  #view({ secrets, ...supplier }: SupplierRecord): SupplierView {
    const { gateways } = this.deps;
    return {
      ...supplier,
      known_secrets: gateways.knownSecrets({ secrets }),
      missing_secrets: gateways.missingSecrets({ ...supplier, secrets }),
    };
  }
}

/**
 * Keep the costs that a supplier gave, when the store starts to ship by itself.
 *
 * @param db The database.
 * @param from The supplier.
 * @param to The store.
 */
async function copyCosts(db: Db, from: string, to: string): Promise<void> {
  await sql`
    insert into ${sql.table("supplier_product")}
      (id, supplier_id, variant_id, supplier_sku, unit_cost, currency_code)
    select 'suprod_' || replace(gen_random_uuid()::text, '-', ''), ${to}, sold.variant_id,
      coalesce(variant.sku, sold.variant_id), sold.unit_cost, sold.currency_code
    from ${sql.table("supplier_product")} sold join variant on variant.id = sold.variant_id
    where sold.supplier_id = ${from}
    on conflict (supplier_id, variant_id) do nothing`.execute(db);
}

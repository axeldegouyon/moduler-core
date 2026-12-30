import { lockKey, newId, notFound, type OwnChanges } from "@moduler/sdk/feature";
import { SupplierError, type SupplierGateway } from "@moduler/sdk/service";
import type { PhysicalDb as Db, PhysicalTables } from "../tables.ts";
import { MANUAL, OWN, type SupplierGateways } from "./gateways.ts";
import type { SupplierRecord } from "./records.ts";

/** The supplier of a new store: a person, whom the operators tell about each order. */
const FIRST = { name: "Supplier", adapter_key: MANUAL, ship_from_country: "fr" };

interface Dependencies {
  db: Db;
  changes: OwnChanges<PhysicalTables>;
  gateways: Pick<SupplierGateways, "of">;
}

/** Who ships the orders: the store itself, or one supplier at a time. */
export class Suppliers {
  private readonly deps: Dependencies;

  /** @param deps The database and what talks to the suppliers. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /** @returns Every supplier, by name. */
  list(): Promise<SupplierRecord[]> {
    return this.#all(this.deps.db).orderBy("name").execute();
  }

  /** @returns The one that ships the new orders. */
  async active(): Promise<SupplierRecord> {
    const supplier = await this.#all(this.deps.db).where("is_active", "=", true).executeTakeFirst();
    if (!supplier) throw notFound("The store has no active supplier");
    return supplier;
  }

  /** @param id A supplier; the active one when it is not given. @returns It. */
  async get(id?: string): Promise<SupplierRecord> {
    if (!id) return this.active();
    const supplier = await this.#all(this.deps.db).where("id", "=", id).executeTakeFirst();
    if (!supplier) throw notFound("Unknown supplier");
    return supplier;
  }

  /** @returns The active supplier. A new store gets one: it can sell at once. */
  async ensureActive(): Promise<SupplierRecord> {
    const known = await this.#all(this.deps.db).orderBy("created_at").execute();
    const active = known.find(({ is_active }) => is_active);
    if (active) return active;
    const { id } = known[0] ?? (await this.#add(FIRST));
    await this.activate(id);
    return this.active();
  }

  /** @returns The store itself, as the one who ships. */
  async own(): Promise<SupplierRecord> {
    const known = await this.#all(this.deps.db).where("adapter_key", "=", OWN).executeTakeFirst();
    if (known) return known;
    // It ships from where the store already does.
    const { ship_from_country } = await this.ensureActive();
    return this.#add({ name: "The store", adapter_key: OWN, ship_from_country });
  }

  /** @returns The last supplier that was not the store itself. */
  async lastExternal(): Promise<SupplierRecord> {
    const known = await this.#all(this.deps.db)
      .where("adapter_key", "!=", OWN)
      .orderBy("is_active", "desc")
      .orderBy("updated_at", "desc")
      .executeTakeFirst();
    return known ?? this.#add(FIRST);
  }

  /** @param id The supplier that ships the orders from now on. Those already placed keep theirs. */
  async activate(id: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      // Two rows that are active, even for an instant, are refused by the database.
      await lockKey(db, "supplier.is_active");
      const updated_at = new Date();
      await db
        .updateTable("supplier")
        .set({ is_active: false, updated_at })
        .where("is_active", "=", true)
        .where("id", "!=", id)
        .execute();
      await db
        .updateTable("supplier")
        .set({ is_active: true, updated_at })
        .where("id", "=", id)
        .execute();
    });
  }

  /** @param supplier A supplier. @returns What talks to it. @throws {SupplierError} If its account is not complete. */
  gateway(supplier: SupplierRecord): SupplierGateway {
    return this.deps.gateways.of(supplier);
  }

  /** @param supplier A supplier. @returns Whether it calls the store when an order changes. */
  canCall(supplier: SupplierRecord): boolean {
    try {
      return this.gateway(supplier).capabilities().callbacks;
    } catch (error) {
      if (error instanceof SupplierError) return false;
      throw error;
    }
  }

  /** @param adapter_key A connector. @returns The name of a supplier that needs it, or null. */
  async usedBy(adapter_key: string): Promise<string | null> {
    const row = await this.#all(this.deps.db)
      .where("adapter_key", "=", adapter_key)
      .executeTakeFirst();
    return row?.name ?? null;
  }

  /** @param db The database. @returns The suppliers that are not deleted. */
  #all(db: Db) {
    return db.selectFrom("supplier").selectAll().where("deleted_at", "is", null);
  }

  /** @param input A supplier. @returns It, once it is written. */
  #add(
    input: Pick<SupplierRecord, "name" | "adapter_key" | "ship_from_country">,
  ): Promise<SupplierRecord> {
    return this.deps.db
      .insertInto("supplier")
      .values({ id: newId("sup"), ...input })
      .returningAll()
      .executeTakeFirstOrThrow();
  }
}

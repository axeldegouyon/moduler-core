import {
  anyOf,
  anywhere,
  conflict,
  LISTS,
  newId,
  type OwnChanges,
  productTag,
  sql,
  touch,
} from "@moduler/core/module";
import physicalModule from "../index.ts";
import type { PhysicalDb as Db, PhysicalTables } from "../tables.ts";

/** No bundle holds as many of one variant: above it, no page changes. */
const PLENTY = 1_000;

/** What a line of an order needs of a variant. For a bundle, there is one per part. */
export interface StockNeed {
  order_line_id: string;
  variant_id: string;
  quantity: number;
}

/** What a place holds. */
export interface StockLevelInput {
  variant_id: string;
  location_id: string;
  /** Null when it is never out of stock. */
  on_hand: number | null;
}

interface Level {
  variant_id: string;
  location_id: string;
  on_hand: number | null;
  reserved: number;
  /** A place that is closed sells nothing more, but ships what it kept. */
  is_active: boolean;
}

/**
 * Read how many units can be sold. A bundle has as many as its scarcest part allows.
 *
 * @param db The database.
 * @param variantIds The variants.
 * @returns The units by id: 0 when nothing is known, infinity when it is never out of stock.
 */
export async function readStock(
  db: Db,
  variantIds: readonly string[],
): Promise<Map<string, number>> {
  if (variantIds.length === 0) return new Map();
  const { rows } = await sql<{ id: string; units: number | null }>`
    with part as (
      select variant.id, coalesce(held.component_id, variant.id) as part_id,
        coalesce(held.quantity, 1) as quantity
      from variant left join variant_component held on held.variant_id = variant.id
      where variant.id = ${anyOf(variantIds)}
    ), stock as (
      select level.variant_id, bool_or(level.on_hand is null) as is_endless,
        greatest(sum(level.on_hand - level.reserved), 0) as units
      from ${sql.table("stock_level")} level
      join ${sql.table("stock_location")} place on place.id = level.location_id and place.is_active
      where level.variant_id in (select part_id from part)
      group by level.variant_id
    )
    select part.id, min(case when stock.is_endless then null
      else floor(coalesce(stock.units, 0) / part.quantity) end) as units
    from part left join stock on stock.variant_id = part.part_id
    group by part.id`.execute(db);
  return new Map(rows.map(({ id, units }) => [id, units ?? Infinity]));
}

interface Dependencies {
  db: Db;
  changes: OwnChanges<PhysicalTables>;
}

/** The stock of the store, in every place. */
export class Stock {
  private readonly deps: Dependencies;

  /** @param deps The database and its changes. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /**
   * Keep units for an order. It is the last thing that a transaction does: everyone who buys the
   * same variant waits until it ends.
   *
   * @param db The transaction.
   * @param needs What the lines need.
   * @throws {StoreError} If one is missing: nothing is then kept.
   */
  async reserve(db: Db, needs: readonly StockNeed[]): Promise<void> {
    if (needs.length === 0) return;
    const levels = await this.#lock(db, needs);
    const before = unitsOf(levels);
    const kept: (StockNeed & { location_id: string })[] = [];
    for (const need of needs) {
      const own = levels.filter((one) => one.is_active && one.variant_id === need.variant_id);
      // One place ships the whole line when it can.
      const whole = own.find((level) => freeOf(level) >= need.quantity);
      let missing = need.quantity;
      for (const level of whole ? [whole] : own) {
        const quantity = Math.min(missing, Math.max(freeOf(level), 0));
        if (quantity === 0) continue;
        level.reserved += quantity;
        missing -= quantity;
        const { order_line_id, variant_id } = need;
        kept.push({ order_line_id, variant_id, quantity, location_id: level.location_id });
      }
      if (missing > 0) throw conflict("There is not enough stock left");
    }
    await this.#write(db, levels);
    await db
      .insertInto("stock_reservation")
      .values(kept)
      .onConflict((key) =>
        key
          .columns(["order_line_id", "variant_id", "location_id"])
          .doUpdateSet({ quantity: sql`stock_reservation.quantity + excluded.quantity` }),
      )
      .execute();
    await this.#touch(db, before, unitsOf(levels));
  }

  /**
   * Give back units that an order kept and will not ship.
   *
   * @param db The transaction.
   * @param needs What the lines do not need any more.
   */
  release(db: Db, needs: readonly StockNeed[]): Promise<void> {
    return this.#consume(db, needs, false);
  }

  /**
   * Take out of the stock what was shipped.
   *
   * @param db The transaction.
   * @param needs What the parcels hold.
   */
  ship(db: Db, needs: readonly StockNeed[]): Promise<void> {
    return this.#consume(db, needs, true);
  }

  /**
   * Put back on the shelf what a customer returned.
   *
   * @param db The transaction.
   * @param parts What came back.
   */
  async restock(db: Db, parts: readonly Omit<StockNeed, "order_line_id">[]): Promise<void> {
    if (parts.length === 0) return;
    const levels = await this.#lock(db, parts);
    const before = unitsOf(levels);
    for (const { variant_id, quantity } of parts) {
      const level = levels.find((one) => one.variant_id === variant_id);
      if (level && level.on_hand !== null) level.on_hand += quantity;
    }
    await this.#write(db, levels);
    await this.#touch(db, before, unitsOf(levels));
  }

  /**
   * Say what places hold, after a count or from the supplier.
   *
   * @param rows What they hold. The units already kept for orders are part of it.
   * @param db A transaction, if there is one.
   */
  async set(rows: readonly StockLevelInput[], db?: Db): Promise<void> {
    if (rows.length === 0) return;
    await this.deps.changes.run(async (transaction) => {
      const before = unitsOf(await this.#lock(transaction, rows));
      await transaction
        .insertInto("stock_level")
        .values([...rows].sort((a, b) => (a.variant_id < b.variant_id ? -1 : 1)))
        .onConflict((key) =>
          key.columns(["variant_id", "location_id"]).doUpdateSet({
            on_hand: sql`excluded.on_hand`,
            updated_at: new Date(),
          }),
        )
        .execute();
      await this.#touch(transaction, before, unitsOf(await this.#lock(transaction, rows)));
    }, db);
  }

  /**
   * Find the place where a store keeps its stock, which is made if it has none.
   *
   * @param db A transaction, or the database.
   * @returns Its id.
   */
  async mainPlace(db: Db = this.deps.db): Promise<string> {
    const place = await db
      .selectFrom("stock_location")
      .select("id")
      .where("is_active", "=", true)
      .orderBy("created_at")
      .limit(1)
      .executeTakeFirst();
    if (place) return place.id;
    const id = newId("loc");
    await db.insertInto("stock_location").values({ id, name: "Main" }).execute();
    return id;
  }

  /** @param db The transaction. @param needs What leaves the orders. @param isShipped Whether it leaves the shelf too. */
  async #consume(db: Db, needs: readonly StockNeed[], isShipped: boolean): Promise<void> {
    if (needs.length === 0) return;
    const levels = await this.#lock(db, needs);
    const before = unitsOf(levels);
    const reservations = await db
      .selectFrom("stock_reservation")
      .selectAll()
      .where("order_line_id", "=", anyOf(needs.map(({ order_line_id }) => order_line_id)))
      .execute();
    for (const { order_line_id, variant_id, quantity } of needs) {
      let left = quantity;
      for (const kept of reservations) {
        if (kept.order_line_id !== order_line_id || kept.variant_id !== variant_id) continue;
        const taken = Math.min(left, kept.quantity);
        if (taken === 0) continue;
        left -= taken;
        kept.quantity -= taken;
        const level = levels.find(
          (one) => one.variant_id === variant_id && one.location_id === kept.location_id,
        );
        if (!level) continue;
        level.reserved = Math.max(0, level.reserved - taken);
        if (isShipped && level.on_hand !== null) level.on_hand = Math.max(0, level.on_hand - taken);
      }
    }
    await sql`
      with given as (
        select * from jsonb_to_recordset(${JSON.stringify(reservations)}::jsonb)
          as given(order_line_id text, variant_id text, location_id text, quantity integer)
      ), gone as (
        delete from ${sql.table("stock_reservation")} kept using given
        where given.quantity = 0 and kept.order_line_id = given.order_line_id
          and kept.variant_id = given.variant_id and kept.location_id = given.location_id
      )
      update ${sql.table("stock_reservation")} kept set quantity = given.quantity from given
      where given.quantity > 0 and kept.order_line_id = given.order_line_id
        and kept.variant_id = given.variant_id and kept.location_id = given.location_id
        and kept.quantity <> given.quantity`.execute(db);
    await this.#write(db, levels);
    await this.#touch(db, before, unitsOf(levels));
  }

  /**
   * Lock what the places hold of variants, always in the same order: two orders cannot wait for
   * each other.
   *
   * @param db The transaction.
   * @param needs The variants.
   * @returns The rows, the first place first.
   */
  async #lock(db: Db, needs: readonly { variant_id: string }[]): Promise<Level[]> {
    const { rows } = await sql<Level>`
      select level.variant_id, level.location_id, level.on_hand, level.reserved, place.is_active
      from ${sql.table("stock_level")} level
      join ${sql.table("stock_location")} place on place.id = level.location_id
      where level.variant_id = ${anyOf(needs.map((need) => need.variant_id))}
      order by level.variant_id, place.created_at, place.id
      for update of level`.execute(db);
    return rows;
  }

  /** @param db The transaction. @param levels The rows, once changed. */
  async #write(db: Db, levels: readonly Level[]): Promise<void> {
    if (levels.length === 0) return;
    await sql`
      update ${sql.table("stock_level")} level
      set on_hand = given.on_hand, reserved = given.reserved, updated_at = now()
      from jsonb_to_recordset(${JSON.stringify(levels)}::jsonb)
        as given(variant_id text, location_id text, on_hand integer, reserved integer)
      where level.variant_id = given.variant_id and level.location_id = given.location_id
        and (level.on_hand is distinct from given.on_hand or level.reserved <> given.reserved)`.execute(
      db,
    );
  }

  /**
   * Say which products come back in stock, or run out. The others keep their pages: a store that
   * sells a lot would otherwise draw them again after every order.
   *
   * @param db The transaction.
   * @param before The units before the change.
   * @param after The units after it.
   */
  async #touch(
    db: Db,
    before: ReadonlyMap<string, number>,
    after: ReadonlyMap<string, number>,
  ): Promise<void> {
    const moved = [...new Set([...before.keys(), ...after.keys()])]
      .map((id) => ({ id, before: before.get(id) ?? 0, after: after.get(id) ?? 0 }))
      .map((row) => ({
        ...row,
        before: Math.min(row.before, PLENTY),
        after: Math.min(row.after, PLENTY),
      }))
      .filter((row) => row.before !== row.after);
    if (moved.length === 0) return;
    const { rows } = await sql<{ product_id: string }>`
      select distinct variant.product_id
      from jsonb_to_recordset(${JSON.stringify(moved)}::jsonb)
        as moved(id text, before integer, after integer)
      join (
        select id as variant_id, id as part_id, 1 as quantity from variant
        union all select variant_id, component_id, quantity from variant_component
      ) part on part.part_id = moved.id
      join variant on variant.id = part.variant_id
      where (moved.before >= part.quantity) <> (moved.after >= part.quantity)`.execute(db);
    if (rows.length > 0) touch(db, LISTS, ...rows.map(({ product_id }) => productTag(product_id)));
  }

  /**
   * List what the main place holds, for the admin. A bundle is not there: its parts are.
   *
   * @param page Which ones.
   * @returns The variants with their stock, and how many match.
   */
  async list({ q, limit, offset }: { q?: string; limit: number; offset: number }) {
    const { db } = this.deps;
    const place = await this.mainPlace();
    const found = db
      .selectFrom("variant")
      .innerJoin("product", "product.id", "variant.product_id")
      .leftJoin("stock_level as level", (join) =>
        join.onRef("level.variant_id", "=", "variant.id").on("level.location_id", "=", place),
      )
      .where("product.kind", "=", physicalModule.name)
      .where("variant.deleted_at", "is", null)
      .where("product.deleted_at", "is", null)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom("variant_component")
              .select("variant_id")
              .whereRef("variant_id", "=", "variant.id"),
          ),
        ),
      )
      .$if(Boolean(q), (query) =>
        query.where((row) =>
          row.or([
            row("variant.sku", "ilike", anywhere(q!)),
            row("product.handle", "ilike", anywhere(q!)),
            row.exists(
              row
                .selectFrom("product_text")
                .select("title")
                .whereRef("product_id", "=", "product.id")
                .where("title", "ilike", anywhere(q!)),
            ),
          ]),
        ),
      );
    const [levels, { count }] = await Promise.all([
      found
        .select(["variant.id as variant_id", "variant.sku", "variant.product_id"])
        .select(["product.handle", "level.on_hand", "level.reserved"])
        .select(sql<boolean>`level.variant_id is not null`.as("is_known"))
        .orderBy("variant.sku")
        .orderBy("variant.id")
        .limit(limit)
        .offset(offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    // Without a row there is nothing to sell; with an empty one, it is never out of stock.
    return {
      levels: levels.map(({ is_known, on_hand, reserved, ...level }) => ({
        ...level,
        on_hand: is_known ? on_hand : 0,
        reserved: reserved ?? 0,
      })),
      count,
    };
  }
}

/** @param level What a place holds. @returns What nobody reserved yet. */
const freeOf = ({ on_hand, reserved }: Level): number =>
  on_hand === null ? Infinity : on_hand - reserved;

/** @param levels What the places hold. @returns What is free, by variant. */
function unitsOf(levels: readonly Level[]): Map<string, number> {
  const units = new Map<string, number>();
  for (const level of levels) {
    if (!level.is_active) continue;
    units.set(level.variant_id, (units.get(level.variant_id) ?? 0) + freeOf(level));
  }
  return units;
}

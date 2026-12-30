import { isDeepStrictEqual } from "node:util";
import { roundMoney } from "@moduler/contracts";
import type { ProductPrice } from "@moduler/contracts/shop";
import { type RawBuilder, sql } from "kysely";
import { touchVariants } from "../tags/index.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, json } from "../platform/database.js";
import { invalid, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { defineJob, type Queue } from "../platform/queue.js";
import { lowestPriorPrice } from "./history.js";
import {
  type Market,
  type PriceConfig,
  type PriceRules,
  rulesOf,
  shownHistory,
  sourceOf,
} from "./rules.js";

/** What a variant costs in a currency. */
export interface VariantPrice {
  /** One unit, without a sale. */
  base: number;
  /** What one unit costs from a quantity, the smallest first. */
  tiers: { from: number; amount: number }[];
  /** The lowest price of the sales of the moment. */
  sale: number | null;
}

/** A price that an operator or a file gives. */
export interface PriceInput {
  currency_code: string;
  min_quantity: number;
  amount: number;
}

/** What an operator says of a sale. */
export interface SaleInput {
  name: string;
  is_active: boolean;
  starts_at: Date | null;
  ends_at: Date | null;
  prices: { variant_id: string; currency_code: string; amount: number }[];
}

/** A sale begins or ends. */
export const turnSale = defineJob<{ id: string }>("turn-sale");

/** @param now The moment. @returns Whether the sale `list` is on, in SQL. */
const isOn = (now: Date): RawBuilder<boolean> =>
  sql<boolean>`list.is_active and (list.starts_at is null or list.starts_at <= ${now})
    and (list.ends_at is null or list.ends_at > ${now})`;

/**
 * Read what variants cost.
 *
 * @param db The database.
 * @param config How the store makes its prices.
 * @param variantIds The variants.
 * @param market Who sees them.
 * @param now The moment, for the sales.
 * @returns Their prices by id. One without a price in this currency is left out.
 */
export async function readPrices(
  db: Db,
  config: PriceConfig,
  variantIds: readonly string[],
  market: Market,
  now: Date = new Date(),
): Promise<Map<string, VariantPrice>> {
  const prices = new Map<string, VariantPrice>();
  const source = sourceOf(rulesOf(config), market);
  if (variantIds.length === 0 || !source) return prices;
  const { compute } = source;
  const { rows } = await sql<{ id: string; from: number; amount: number; sale: number | null }>`
    select price.variant_id as id, price.min_quantity as "from", price.amount, sale.amount as sale
    from variant_price price
    left join lateral (
      select min(cut.amount) as amount
      from price_list_price cut join price_list list on list.id = cut.price_list_id
      where price.min_quantity = 1 and cut.variant_id = price.variant_id
        and cut.currency_code = price.currency_code and ${isOn(now)}
    ) sale on true
    where price.variant_id = ${anyOf(variantIds)} and price.currency_code = ${source.currency}
    order by price.variant_id, price.min_quantity`.execute(db);
  for (const { id, from, amount, sale } of rows) {
    if (from > 1) prices.get(id)?.tiers.push({ from, amount: compute(amount) });
    else prices.set(id, { base: compute(amount), tiers: [], sale: sale && compute(sale) });
  }
  return prices;
}

/**
 * Get what one unit costs.
 *
 * @param price The prices of the variant.
 * @param quantity How many are bought.
 * @returns The lowest of the price for this quantity and of the sale.
 */
export function unitPrice({ base, tiers, sale }: VariantPrice, quantity: number): number {
  const tier = tiers.findLast(({ from }) => from <= quantity)?.amount ?? base;
  return Math.min(tier, sale ?? tier);
}

/**
 * Describe a price for the shop.
 *
 * @param price The prices of the variant.
 * @param currency Their currency.
 * @param lowestPrior The lowest price of the 30 days before the sale, if it is known.
 * @returns The price of one unit.
 */
export function shownPrice(
  price: VariantPrice,
  currency: string,
  lowestPrior: number | null = null,
): ProductPrice {
  const amount = unitPrice(price, 1);
  const isOnSale = amount < price.base;
  return {
    amount,
    currency,
    compareAt: isOnSale ? price.base : null,
    lowestPrior: isOnSale ? lowestPrior : null,
  };
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send">;
  config: PriceConfig;
}

/** The prices of the variants, their sales and their history. */
export class Prices {
  /** @param deps The database, the queue and how the store makes its prices. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Replace the prices of variants. Whoever calls it says that the products change.
   *
   * @param db The transaction.
   * @param prices By id of variant.
   */
  async replace(db: Db, prices: ReadonlyMap<string, readonly PriceInput[]>): Promise<void> {
    if (prices.size === 0) return;
    const rows = [...prices].flatMap(([variant_id, list]) => {
      const bases = new Set(
        list.flatMap(({ min_quantity, currency_code }) =>
          min_quantity === 1 ? [currency_code] : [],
        ),
      );
      const orphan = list.find(({ currency_code }) => !bases.has(currency_code));
      if (orphan) throw invalid(`A price in ${orphan.currency_code} is missing for one unit`);
      return list.map((price) => ({ ...rounded(price), variant_id }));
    });
    await db.deleteFrom("variant_price").where("variant_id", "=", anyOf(prices.keys())).execute();
    if (rows.length > 0) await db.insertInto("variant_price").values(rows).execute();
  }

  /**
   * Keep what variants cost from now on, for the lowest price of 30 days. Nothing is written when
   * nothing changes, nor for a product that nobody could see.
   *
   * @param db The transaction.
   * @param variantIds The variants.
   * @param now The moment.
   */
  async record(db: Db, variantIds: readonly string[], now: Date = new Date()): Promise<void> {
    if (variantIds.length === 0) return;
    await sql`
      insert into price_change (variant_id, currency_code, changed_at, amount, on_sale)
      select price.variant_id, price.currency_code, ${now}, least(price.amount, sale.amount),
        coalesce(sale.amount < price.amount, false)
      from variant_price price
      join variant on variant.id = price.variant_id and variant.deleted_at is null
      join product on product.id = variant.product_id and product.status = 'PUBLISHED'
        and product.deleted_at is null
      left join lateral (
        select min(cut.amount) as amount
        from price_list_price cut join price_list list on list.id = cut.price_list_id
        where cut.variant_id = price.variant_id and cut.currency_code = price.currency_code
          and ${isOn(now)}
      ) sale on true
      left join lateral (
        select amount, on_sale from price_change known
        where known.variant_id = price.variant_id and known.currency_code = price.currency_code
        order by changed_at desc limit 1
      ) last on true
      where price.min_quantity = 1 and price.variant_id = ${anyOf(variantIds)}
        and (last.amount is distinct from least(price.amount, sale.amount)
          or last.on_sale is distinct from coalesce(sale.amount < price.amount, false))
      on conflict (variant_id, currency_code, changed_at)
        do update set amount = excluded.amount, on_sale = excluded.on_sale`.execute(db);
  }

  /**
   * Find the lowest price of the 30 days before the sale of variants.
   *
   * @param variantIds The variants that are on sale.
   * @param market Who sees them.
   * @returns The prices by id, for those that have one.
   */
  async lowestPrior(variantIds: readonly string[], market: Market): Promise<Map<string, number>> {
    const lowest = new Map<string, number>();
    if (variantIds.length === 0) return lowest;
    const { db, config } = this.deps;
    const [known, typed] = await Promise.all([
      db.selectFrom("price_rule").selectAll().orderBy("changed_at").execute(),
      db
        .selectFrom("price_change")
        .select(["variant_id", "currency_code", "changed_at", "amount", "on_sale"])
        .where("variant_id", "=", anyOf(variantIds))
        .execute(),
    ]);
    // Nothing is written until the rules change for the first time.
    const rules = known.length > 0 ? known : [{ changed_at: new Date(0), rules: rulesOf(config) }];
    for (const [id, history] of Map.groupBy(typed, ({ variant_id }) => variant_id)) {
      const price = lowestPriorPrice(shownHistory(history, rules, market));
      if (price !== null) lowest.set(id, price);
    }
    return lowest;
  }

  /**
   * Keep how the prices were made, for the lowest price of 30 days, when it changes.
   *
   * @param before The store before the change.
   * @param after The store after.
   */
  async keepRules(before: PriceConfig, after: PriceConfig): Promise<void> {
    const [old, rules] = [rulesOf(before), rulesOf(after)];
    if (isDeepStrictEqual(old, rules)) return;
    const row = (changed_at: Date, value: PriceRules) => ({ changed_at, rules: json(value) });
    await this.deps.db
      .insertInto("price_rule")
      // The first change also says how the prices were made until then.
      .values([row(new Date(0), old), row(new Date(), rules)])
      .onConflict((conflict) => conflict.column("changed_at").doNothing())
      .execute();
  }

  /**
   * List the sales, the last one first.
   *
   * @param page Which ones.
   * @returns The sales, with the number of their prices, and how many there are.
   */
  async sales({ q, limit, offset }: { q?: string; limit: number; offset: number }) {
    const { db } = this.deps;
    const found = db
      .selectFrom("price_list")
      .$if(Boolean(q), (query) => query.where(sql<boolean>`strpos(lower(name), lower(${q})) > 0`));
    const [sales, { count }] = await Promise.all([
      found
        .selectAll()
        .select((row) =>
          row
            .selectFrom("price_list_price")
            .select(sql<number>`count(distinct variant_id)`.as("count"))
            .whereRef("price_list_id", "=", "price_list.id")
            .as("variants"),
        )
        .orderBy("created_at", "desc")
        .limit(limit)
        .offset(offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    return { sales: sales.map((sale) => ({ ...sale, variants: sale.variants ?? 0 })), count };
  }

  /** @param id A sale. @returns It, with its prices and the names of what it sells. */
  async sale(id: string) {
    const { db } = this.deps;
    const sale = await db
      .selectFrom("price_list")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!sale) throw notFound("Unknown sale");
    const prices = await db
      .selectFrom("price_list_price as price")
      .innerJoin("variant", "variant.id", "price.variant_id")
      .leftJoin("variant_price as usual", (join) =>
        join
          .onRef("usual.variant_id", "=", "price.variant_id")
          .onRef("usual.currency_code", "=", "price.currency_code")
          .on("usual.min_quantity", "=", 1),
      )
      .select(["price.variant_id", "price.currency_code", "price.amount", "usual.amount as usual"])
      .select(["variant.product_id", "variant.title", "variant.sku"])
      .where("price.price_list_id", "=", id)
      .orderBy("variant.product_id")
      .orderBy("variant.position")
      .execute();
    return { ...sale, prices };
  }

  /**
   * Create a sale, or replace one.
   *
   * @param id The sale; null for a new one.
   * @param input What the operator says.
   * @returns Its id.
   */
  async saveSale(id: string | null, { prices, ...sale }: SaleInput): Promise<string> {
    const { changes, queue } = this.deps;
    if (sale.starts_at && sale.ends_at && sale.ends_at <= sale.starts_at) {
      throw invalid("A sale must end after it starts");
    }
    return changes.run(async (db) => {
      const own = id ?? newId("list");
      const before = id ? await this.#variantsOf(db, id) : [];
      if (id) {
        const { numUpdatedRows } = await db
          .updateTable("price_list")
          .set({ ...sale, updated_at: new Date() })
          .where("id", "=", id)
          .executeTakeFirst();
        if (!numUpdatedRows) throw notFound("Unknown sale");
        await db.deleteFrom("price_list_price").where("price_list_id", "=", id).execute();
      } else {
        await db
          .insertInto("price_list")
          .values({ id: own, ...sale })
          .execute();
      }
      if (prices.length > 0) {
        const rows = prices.map((price) => ({ ...rounded(price), price_list_id: own }));
        await db.insertInto("price_list_price").values(rows).execute();
      }
      const now = Date.now();
      for (const at of [sale.starts_at, sale.ends_at]) {
        if (at && at.getTime() > now) await queue.send(db, turnSale, { id: own }, at);
      }
      const variants = [...new Set([...before, ...prices.map(({ variant_id }) => variant_id)])];
      await this.#changed(db, variants);
      return own;
    });
  }

  /** @param id The sale to delete. */
  async deleteSale(id: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      const variants = await this.#variantsOf(db, id);
      await db.deleteFrom("price_list").where("id", "=", id).execute();
      await this.#changed(db, variants);
    });
  }

  /** @param id A sale that begins or ends at this moment: its prices change. */
  async turn(id: string): Promise<void> {
    await this.deps.changes.run(async (db) => this.#changed(db, await this.#variantsOf(db, id)));
  }

  /** @param db The transaction. @param variantIds Variants whose price may be another one. */
  async #changed(db: Db, variantIds: readonly string[]): Promise<void> {
    await this.record(db, variantIds);
    await touchVariants(db, variantIds);
  }

  /** @param db The transaction. @param id A sale. @returns What it sells. */
  async #variantsOf(db: Db, id: string): Promise<string[]> {
    const rows = await db
      .selectFrom("price_list_price")
      .select("variant_id")
      .distinct()
      .where("price_list_id", "=", id)
      .execute();
    return rows.map(({ variant_id }) => variant_id);
  }
}

/** @param price A price that someone typed. @returns It, with the decimals of its currency. */
function rounded<T extends { amount: number; currency_code: string }>(price: T): T {
  return { ...price, amount: roundMoney(price.amount, price.currency_code) };
}

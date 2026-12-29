import { type RegionSetup, roundMoney, type StoreConfig } from "@moduler/config";
import { sql } from "kysely";
import type { Alerts } from "../alerts/index.js";
import { type LineComponent, partsOf, readProductTexts, textOf } from "../catalog/index.js";
import type { ModuleRegistry } from "../modules/index.js";
import { type Db, json } from "../platform/database.js";
import { addDays, startOfDay } from "../platform/day.js";
import { invalid } from "../platform/errors.js";
import { type VatClass, vatRateOf } from "../platform/money.js";
import { readPrices, unitPrice } from "../prices/index.js";
import type { ShippingQuotes } from "../supply/index.js";
import {
  type DailyPnl,
  dailyPnl,
  type DayTotals,
  type ProductEconomics,
  productEconomics,
} from "./economics.js";

/** Where a store buys advertising that no module of its own knows. */
const OTHER_CHANNEL = { name: "other", title: null };

/** What a variant earns. */
export interface VariantEconomics extends ProductEconomics {
  variantId: string;
  /** What it is made of: itself, or the parts of a bundle. */
  componentIds: string[];
  sku: string | null;
  title: string;
}

/** What a day earned. */
export interface DayReport extends DailyPnl {
  note: { cause: string; updatedBy: string; updatedAt: Date } | null;
}

/** What a channel cost in a day. */
export interface AdSpendInput {
  day: string;
  channel: string;
  amount: number;
  currency_code: string;
}

interface Dependencies {
  db: Db;
  quotes: Pick<ShippingQuotes, "averageCosts">;
  alerts: Pick<Alerts, "raise">;
  registry: Pick<ModuleRegistry, "adChannels">;
  config: Pick<
    StoreConfig,
    "economics" | "regions" | "defaultRegion" | "defaultLocale" | "identity"
  >;
}

/** The products that an alert names. */
const MAX_NAMED = 10;

/** Tells what the products and the days earn, in the currency of the main region. */
export class Reports {
  /** @param deps The database, the shipping costs and the settings. */
  constructor(private readonly deps: Dependencies) {}

  /** The currency of the reports. */
  get currency(): string {
    return this.#region.currency;
  }

  /** Where the store may buy advertising: what its modules know, and all the rest. */
  get channels(): { name: string; title: string | null }[] {
    return [...this.deps.registry.adChannels(), OTHER_CHANNEL];
  }

  /** The main region. */
  get #region(): RegionSetup {
    const { regions, defaultRegion } = this.deps.config;
    return regions.find(({ id }) => id === defaultRegion)!;
  }

  /**
   * Compute what each variant earns, before any advertising.
   *
   * @returns The variants whose cost is known, the worst first.
   */
  async variants(): Promise<VariantEconomics[]> {
    const { db, quotes, config } = this.deps;
    const { currency } = this;
    const region = this.#region;
    const variants = await this.#catalog();
    const ids = variants.map(({ id }) => id);
    const [prices, texts, costs, shippingCost] = await Promise.all([
      readPrices(db, ids, currency),
      readProductTexts(db, [...new Set(variants.map(({ product_id }) => product_id))]),
      this.#costs(),
      quotes.averageCosts([...region.countries], currency),
    ]);
    return variants
      .flatMap((variant): VariantEconomics[] => {
        const price = prices.get(variant.id);
        const parts = partsOf([{ ...variant, variant_id: variant.id, quantity: 1 }]);
        if (!price || parts.some((part) => !costs.has(part.variant_id))) return [];
        const vat = vatRateOf(region, region.countries[0]!, variant.vat_class);
        const title = textOf(
          texts.get(variant.product_id) ?? {},
          "title",
          config.defaultLocale,
          config.defaultLocale,
        );
        const amounts = {
          price: unitPrice(price, 1) / (1 + vat / 100),
          unitCost: parts.reduce(
            (sum, part) => sum + costs.get(part.variant_id)! * part.quantity,
            0,
          ),
          shippingCost: shippingCost(variant.weight_g ?? 0),
        };
        return [
          {
            ...{ variantId: variant.id, sku: variant.sku },
            componentIds: parts.map(({ variant_id }) => variant_id),
            title: [title, variant.name].filter(Boolean).join(" – "),
            ...productEconomics(amounts, config.economics, currency),
          },
        ];
      })
      .sort((a, b) => a.contributionMarginPercent - b.contributionMarginPercent);
  }

  /**
   * Compute what each day earned.
   *
   * @param from The first day, such as `2026-12-01`.
   * @param to The last day, included.
   * @returns The days, the last one first.
   */
  async days(from: string, to: string): Promise<DayReport[]> {
    const { db, config } = this.deps;
    const { currency } = this;
    const { timeZone } = config.identity;
    const start = startOfDay(timeZone, from);
    const end = startOfDay(timeZone, addDays(to, 1));
    const dayOf = (column: string) =>
      sql<string>`to_char(${sql.ref(column)} at time zone ${timeZone}, 'YYYY-MM-DD')`;
    const [sales, refunds, costs, spend, notes] = await Promise.all([
      sql<{ day: string; orders: number; revenue: number }>`
        select ${dayOf("o.created_at")} as day, count(*)::int as orders,
          sum(o.total - o.tax_total) as revenue
        from "order" o
        where o.created_at >= ${start} and o.created_at < ${end} and o.currency_code = ${currency}
          and (o.total = 0 or exists (
            select from payment p where p.order_id = o.id and p.paid_at is not null))
        group by 1`.execute(db),
      // Refunds include VAT, revenue does not.
      sql<{ day: string; amount: number }>`
        select ${dayOf("r.created_at")} as day,
          sum(r.amount * (o.total - o.tax_total) / nullif(o.total, 0)) as amount
        from refund r join "order" o on o.id = r.order_id
        where r.created_at >= ${start} and r.created_at < ${end} and r.status <> 'FAILED'
          and r.currency_code = ${currency}
        group by 1`.execute(db),
      sql<{ day: string; shipping: number; cogs: number }>`
        select ${dayOf("o.created_at")} as day, sum(coalesce(s.shipping_cost, 0)) as shipping,
          sum(coalesce((select sum(l.unit_cost * l.quantity) from supplier_order_line l
            where l.supplier_order_id = s.id), 0)) as cogs
        from supplier_order s join "order" o on o.id = s.order_id
        where o.created_at >= ${start} and o.created_at < ${end} and s.currency_code = ${currency}
          and s.stage is distinct from 'CANCELLED' and s.handoff_status <> 'CANCELLED'
        group by 1`.execute(db),
      db
        .selectFrom("ad_spend_day")
        .select(["day", "channel", "amount"])
        .where("day", ">=", from)
        .where("day", "<=", to)
        .where("currency_code", "=", currency)
        .execute(),
      db
        .selectFrom("pnl_day_note")
        .selectAll()
        .where("day", ">=", from)
        .where("day", "<=", to)
        .execute(),
    ]);
    const days = new Map<string, DayTotals>();
    for (let day = from; day <= to; day = addDays(day, 1)) days.set(day, emptyDay(day));
    const round = (amount: number) => roundMoney(amount, currency);
    for (const { day, orders, revenue } of sales.rows) {
      Object.assign(days.get(day)!, { orders, revenue: round(revenue) });
    }
    for (const { day, amount } of refunds.rows) days.get(day)!.refunds = round(amount ?? 0);
    for (const { day, shipping, cogs } of costs.rows) {
      Object.assign(days.get(day)!, { shipping: round(shipping), cogs: round(cogs) });
    }
    for (const { day, channel, amount } of spend) days.get(day)!.adSpend[channel] = amount;
    return [...days.values()].reverse().map((totals) => {
      const note = notes.find(({ day }) => day === totals.day);
      return {
        ...dailyPnl(totals, config.economics, currency),
        note: note
          ? { cause: note.cause, updatedBy: note.updated_by, updatedAt: note.updated_at }
          : null,
      };
    });
  }

  /**
   * Write what the advertising cost. A day and a channel that are known are replaced.
   *
   * @param rows The costs.
   * @param source Where they come from.
   * @throws {StoreError} If the store does not know a channel.
   */
  async saveAdSpend(rows: readonly AdSpendInput[], source: "manual" | "csv"): Promise<void> {
    if (rows.length === 0) return;
    const names = this.channels.map(({ name }) => name);
    const unknown = rows.find(({ channel }) => !names.includes(channel));
    if (unknown) {
      throw invalid(`Unknown channel "${unknown.channel}": give one of ${names.join(", ")}`);
    }
    // The last one wins when a file names a day twice.
    const latest = new Map(rows.map((row) => [`${row.day}|${row.channel}`, row]));
    await sql`
      insert into ad_spend_day (day, channel, amount, currency_code, source)
      select day, channel, amount, currency_code, ${source}
      from jsonb_to_recordset(${json([...latest.values()])}::jsonb)
        as given(day date, channel text, amount numeric, currency_code text)
      on conflict (day, channel) do update set amount = excluded.amount,
        currency_code = excluded.currency_code, source = excluded.source, updated_at = now()`.execute(
      this.deps.db,
    );
  }

  /** @param day A day. @param cause Why it lost money. @param operatorId Who says so. */
  async saveNote(day: string, cause: string, operatorId: string): Promise<void> {
    const values = { cause, updated_by: operatorId, updated_at: new Date() };
    await this.deps.db
      .insertInto("pnl_day_note")
      .values({ day, ...values })
      .onConflict((key) => key.column("day").doUpdateSet(values))
      .execute();
  }

  /**
   * Alert the operators about the products that earn too little.
   *
   * @param changedIds The variants whose cost changed; all of them when it is missing.
   */
  async checkMargins(changedIds?: Iterable<string>): Promise<void> {
    const { config, alerts } = this.deps;
    const { marginFloorPercent, breakEvenRoasAlert } = config.economics;
    const changed = changedIds && new Set(changedIds);
    const problems = (await this.variants())
      .filter(({ componentIds }) => !changed || componentIds.some((id) => changed.has(id)))
      .flatMap(({ sku, title, contributionMarginPercent: margin, breakEvenRoas: roas }) => {
        const name = sku ?? title;
        if (margin < marginFloorPercent) return [`${name}: ${margin} %`];
        if (roas === null || roas > breakEvenRoasAlert) return [`${name}: ROAS ${roas ?? "–"}`];
        return [];
      });
    if (problems.length === 0) return;
    const more = problems.length > MAX_NAMED ? "; …" : "";
    const products = `${problems.slice(0, MAX_NAMED).join("; ")}${more}`;
    await alerts.raise("lowMargin", { products });
  }

  /** @returns The variants that the store sells, with what the bundles hold. */
  async #catalog(): Promise<SoldVariant[]> {
    const { rows } = await sql<SoldVariant>`
      select v.id, v.product_id, v.sku, v.title as name, v.weight_g, p.vat_class,
        coalesce((select json_agg(json_build_object(
          'variant_id', c.component_id, 'sku', part.sku, 'quantity', c.quantity))
          from variant_component c join variant part on part.id = c.component_id
          where c.variant_id = v.id), '[]') as components
      from variant v join product p on p.id = v.product_id
      where p.status = 'PUBLISHED' and p.deleted_at is null and v.deleted_at is null
      order by v.id`.execute(this.deps.db);
    return rows;
  }

  /** @returns What the variants cost at the supplier. Zero is a cost that nobody has said yet. */
  async #costs(): Promise<Map<string, number>> {
    const rows = await this.deps.db
      .selectFrom("supplier_product as sold")
      .innerJoin("supplier", "supplier.id", "sold.supplier_id")
      .select(["sold.variant_id", "sold.unit_cost"])
      .where("supplier.is_active", "=", true)
      .where("supplier.deleted_at", "is", null)
      .where("sold.unit_cost", ">", 0)
      .execute();
    return new Map(rows.map(({ variant_id, unit_cost }) => [variant_id, unit_cost]));
  }
}

/** A variant, as the reports read it. */
interface SoldVariant {
  id: string;
  product_id: string;
  sku: string | null;
  name: string;
  weight_g: number | null;
  vat_class: VatClass;
  components: LineComponent[];
}

/** @param day A day. @returns It, without any sale. */
function emptyDay(day: string): DayTotals {
  return { day, revenue: 0, orders: 0, cogs: 0, shipping: 0, refunds: 0, adSpend: {} };
}

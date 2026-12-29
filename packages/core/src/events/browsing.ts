import { sql } from "kysely";
import { type Db, lockKey } from "../platform/database.js";

const DAY_MS = 86_400_000;
/** How many days are ready before they begin. Each night adds the next one. */
const AHEAD = 14;
const NAME = /^browsing_event_(\d{4})(\d{2})(\d{2})$/;

/**
 * What the visitors did. There are many rows, forgotten soon, so each day has a table of its own:
 * to forget a day is to drop its table, which costs nothing and is exact.
 */
export class Browsing {
  /** @param db The database. */
  constructor(private readonly db: Db) {}

  /** @param now Create the table of this day, and of the next ones. */
  async prepare(now: Date = new Date()): Promise<void> {
    const today = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
    const days = Array.from({ length: AHEAD + 1 }, (_, index) => new Date(today + index * DAY_MS));
    const known = new Set((await this.#days()).map(({ name }) => name));
    const missing = days.filter((day) => !known.has(nameOf(day)));
    if (missing.length === 0) return;
    await this.db.transaction().execute(async (db) => {
      // Two servers may start at the same time.
      await lockKey(db, "browsing_event");
      for (const day of missing) {
        await sql`create table if not exists ${sql.table(nameOf(day))}
          partition of browsing_event for values from (${sql.lit(day.toISOString())})
          to (${sql.lit(new Date(day.getTime() + DAY_MS).toISOString())})`.execute(db);
      }
    });
  }

  /** @param before Drop the days that ended before then. */
  async purge(before: Date): Promise<void> {
    for (const { name, day } of await this.#days()) {
      if (day.getTime() + DAY_MS <= before.getTime()) {
        await sql`drop table if exists ${sql.table(name)}`.execute(this.db);
      }
    }
  }

  /** @returns The days that have a table. */
  async #days(): Promise<{ name: string; day: Date }[]> {
    const { rows } = await sql<{ name: string }>`
      select child.relname as name from pg_inherits
      join pg_class child on child.oid = inhrelid
      where inhparent = 'browsing_event'::regclass`.execute(this.db);
    return rows.flatMap(({ name }) => {
      const [, year, month, day] = NAME.exec(name) ?? [];
      if (!year || !month || !day) return [];
      return [{ name, day: new Date(Date.UTC(+year, +month - 1, +day)) }];
    });
  }
}

/** @param day A day. @returns The name of its table. */
const nameOf = (day: Date) =>
  `browsing_event_${day.toISOString().slice(0, 10).replaceAll("-", "")}`;

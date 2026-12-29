import { type ColumnType, Kysely, PostgresDialect, sql, type Transaction } from "kysely";
import pg from "pg";
import type { Tables } from "../tables.js";

/** The database, or a transaction of it. */
export type Db = Kysely<Tables> | Transaction<Tables>;

/** A column that has a value when none is given. */
export type Default<T> = ColumnType<T, T | undefined, T>;
/** A column in JSON. It is written with `json()`: the driver takes a list for one of PostgreSQL. */
export type Json<T> = ColumnType<T, string, string>;
/** A column in JSON that has a value when none is given. */
export type DefaultJson<T> = ColumnType<T, string | undefined, string>;

/** A column in JSON that may be empty. */
export type NullableJson<T> = ColumnType<T | null, string | null | undefined, string | null>;

/** @param value Anything. @returns What a column in JSON takes. */
export const json = (value: unknown): string => JSON.stringify(value);

const { builtins } = pg.types;
/** Amounts have three decimals and counts are small, so a number of JavaScript holds them. */
const NUMBERS = new Set<number>([builtins.NUMERIC, builtins.INT8]);
/** A day has no time zone, so it stays a text. */
const TEXTS = new Set<number>([builtins.DATE]);

const types: pg.CustomTypesConfig = {
  getTypeParser: ((id: number, format?: "text" | "binary") => {
    if (NUMBERS.has(id)) return Number;
    if (TEXTS.has(id)) return (text: string) => text;
    return pg.types.getTypeParser(id, format as "text");
  }) as pg.CustomTypesConfig["getTypeParser"],
};

export interface Connection {
  db: Kysely<Tables>;
  pool: pg.Pool;
}

/**
 * Connect to the database.
 *
 * @param url Its address.
 * @param options How many connections one process may hold, and who hears of one that breaks while
 *   nobody uses it.
 * @returns The connection.
 */
export function openDatabase(
  url: string,
  { size = 20, onError }: { size?: number; onError?: (error: Error) => void } = {},
): Connection {
  const pool = new pg.Pool({
    connectionString: url,
    max: size,
    types,
    application_name: "moduler",
    // A request that forgets its transaction must not keep its locks.
    idle_in_transaction_session_timeout: 60_000,
    statement_timeout: 60_000,
  });
  // Without a listener, a server that restarts would stop the process.
  pool.on("error", (error) => onError?.(error));
  return { pool, db: new Kysely<Tables>({ dialect: new PostgresDialect({ pool }) }) };
}

/**
 * Make the transactions that name the same thing wait for each other, when no row can be locked.
 *
 * @param db A transaction, which holds the lock until its end.
 * @param key What is changed.
 */
export async function lockKey(db: Db, key: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`.execute(db);
}

/** @param error An error. @returns Whether the database refused a second row with the same key. */
export function isDuplicate(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "23505";
}

/** @param error An error. @returns Whether a row would name one that is missing, or that is deleted while in use. */
export function isBrokenLink(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "23503";
}

/** @param text What someone typed. @returns The pattern that finds it anywhere in a text. */
export function anywhere(text: string): string {
  return `%${text.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * Compare a column with a list in one parameter, so that every length of list is the same
 * statement for the database.
 *
 * @param values The values.
 * @returns What follows `=`.
 */
export function anyOf(values: Iterable<string>) {
  return sql<string>`any(${[...new Set(values)]}::text[])`;
}

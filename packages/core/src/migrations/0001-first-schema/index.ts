import { type Kysely, sql } from "kysely";
import { catalog } from "./catalog.js";
import { features } from "./features.js";
import { orders } from "./orders.js";
import { people } from "./people.js";
import { search } from "./search.js";
import { store } from "./store.js";
import { supply } from "./supply.js";

/** What creates the tables. Each part refers to the ones before it. */
export const PARTS = [store, catalog, people, supply, orders, features, search] as const;

/** @param db The transaction of the migration. */
export async function up(db: Kysely<unknown>): Promise<void> {
  for (const part of PARTS) await sql.raw(part).execute(db);
}

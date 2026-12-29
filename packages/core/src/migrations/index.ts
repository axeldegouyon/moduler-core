import type { Migration } from "kysely/migration";
import * as firstSchema from "./0001-first-schema/index.js";

/**
 * Every change of the schema, in the order of their names. One that a store may have run never
 * changes: the next change is a new one.
 */
export const MIGRATIONS: Record<string, Migration> = {
  "0001-first-schema": firstSchema,
};

import type { Kysely } from "kysely";
import { Migrator } from "kysely/migration";
import { MIGRATIONS } from "./index.js";

/**
 * Bring the schema up to date. Two processes that start together do it once: the second one waits.
 *
 * @param db The database.
 * @returns The migrations that ran.
 * @throws If one fails; it then changed nothing.
 */
export async function migrate(db: Kysely<never>): Promise<string[]> {
  const migrator = new Migrator({
    db,
    provider: { getMigrations: () => Promise.resolve(MIGRATIONS) },
    migrationTableName: "schema_migration",
    migrationLockTableName: "schema_migration_lock",
  });
  const { error, results = [] } = await migrator.migrateToLatest();
  if (error) throw error;
  return results.map(({ migrationName }) => migrationName);
}

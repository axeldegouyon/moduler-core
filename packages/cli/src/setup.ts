import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EnvFile } from "./env-file.js";

/** Secrets the store creates itself; the others come from a provider. */
const RANDOM: Readonly<Record<string, "hex" | "base64">> = {
  JWT_SECRET: "hex",
  COOKIE_SECRET: "hex",
  MODULER_SIGNING_SECRET: "hex",
  MODULER_ENCRYPTION_KEY: "hex",
  STOREFRONT_REVALIDATE_SECRET: "hex",
  POSTGRES_PASSWORD: "hex",
  MEDUSA_DB_PASSWORD: "hex",
  UMAMI_DB_PASSWORD: "hex",
  DITTOFEED_DB_PASSWORD: "hex",
  REDIS_PASSWORD: "hex",
  CLICKHOUSE_PASSWORD: "hex",
  UMAMI_APP_SECRET: "hex",
  UMAMI_TWO_FACTOR_KEY: "hex",
  DITTOFEED_PASSWORD: "hex",
  RESTIC_PASSWORD: "hex",
  BACKUP_REPORT_TOKEN: "hex",
  DITTOFEED_SECRET_KEY: "base64",
};

/** Where a store had its own PostgreSQL server for Docker, next to `DATABASE_URL` for npm. */
const FORMER_DATABASE = "EXTERNAL_DATABASE_URL";
/** What `.env.example` wrote in `DATABASE_URL` then. */
const FORMER_EXAMPLE = "postgres://medusa:medusa@localhost:5442/medusa";

/**
 * Keep the database of a store whose `.env` has two addresses, now that there is one.
 *
 * @param env The `.env` of the store.
 * @param example What the version of the store that is here reads.
 * @returns Whether it changed.
 */
function mergeDatabases(env: EnvFile, example: EnvFile): boolean {
  if (!env.names().has(FORMER_DATABASE) || example.names().has(FORMER_DATABASE)) return false;
  const outside = env.get(FORMER_DATABASE);
  if (outside) env.set("DATABASE_URL", outside);
  else if (env.get("DATABASE_URL") === FORMER_EXAMPLE) env.set("DATABASE_URL", "");
  env.remove(FORMER_DATABASE);
  return true;
}

/** @param root The folder of the store. @returns What `.env.example` holds. */
export function readExample(root: string): EnvFile {
  return new EnvFile(readFileSync(join(root, ".env.example"), "utf8"));
}

/** @param root The folder of the store. @returns Its `.env`, or null when there is none. */
export function readEnv(root: string): EnvFile | null {
  const path = join(root, ".env");
  return existsSync(path) ? new EnvFile(readFileSync(path, "utf8")) : null;
}

/** @param root The folder of the store. @returns A `.env` with new random secrets. */
export function newEnv(root: string): EnvFile {
  const env = readExample(root);
  for (const [name, encoding] of Object.entries(RANDOM)) {
    if (env.defined().has(name)) env.set(name, randomBytes(32).toString(encoding));
  }
  return env;
}

/**
 * Write `.env` with a random value for each secret of the store. A file that exists only
 * receives the variables it misses, and gives the value of a former one to what replaced it.
 *
 * @param root The folder of the store.
 * @returns The variables that were added, and whether the file is new.
 */
export function setup(root: string): { isNew: boolean; added: string[] } {
  const fresh = newEnv(root);
  const env = readEnv(root);
  if (!env) {
    fresh.save(join(root, ".env"));
    return { isNew: true, added: [...fresh.defined()] };
  }
  const isMerged = mergeDatabases(env, fresh);
  const known = env.names();
  const added = [...fresh.defined()].filter((name) => !known.has(name));
  for (const name of added) env.set(name, fresh.get(name) ?? "");
  if (isMerged || added.length > 0) env.save(join(root, ".env"));
  return { isNew: false, added };
}

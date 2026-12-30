import { join } from "node:path";
import { storeUrl } from "@moduler/contracts";
import type { BucketOptions } from "./platform/files.js";

type Env = Readonly<Record<string, string | undefined>>;

/** The PostgreSQL that `npm run services` starts, for a store without a server of its own. */
const LOCAL_DATABASE_URL = "postgres://moduler:moduler@localhost:5442/moduler";

/** What a store cannot start without. Everything else is in its database. */
const REQUIRED = ["MODULER_SIGNING_SECRET", "MODULER_ENCRYPTION_KEY"] as const;
/** What it also needs once its files are in a bucket. */
const BUCKET = ["S3_REGION", "S3_FILE_URL", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

/** How long the backend keeps an answer about the catalog when nothing says that it changed. */
const CATALOG_CACHE_SECONDS = 300;

/** Raised at the start when the environment of a store is incomplete. */
export class EnvironmentError extends Error {
  /** One line per variable. */
  readonly problems: readonly string[];

  /** @param problems One line per variable. */
  constructor(problems: readonly string[]) {
    super(`Invalid environment:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    this.name = "EnvironmentError";
    this.problems = problems;
  }
}

/**
 * Check that a store has what it needs to start.
 *
 * @param env The environment.
 * @throws {EnvironmentError} If a variable is missing or empty; the message names each one.
 */
export function assertEnvironment(env: Env): void {
  // A bucket without its address would keep the pictures and show none.
  const names = env.S3_BUCKET?.trim() ? [...REQUIRED, ...BUCKET] : REQUIRED;
  const missing = names.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new EnvironmentError(missing.map((name) => `${name}: is not set`));
  }
}

/**
 * Read the host name customers type.
 *
 * @param env The environment.
 * @returns The value of `STORE_DOMAIN`; the development server when it is empty.
 * @throws {EnvironmentError} If it is not a host name.
 */
export function storeDomain(env: Env): string {
  const domain = env.STORE_DOMAIN?.trim() || "localhost:3000";
  if (!/^(localhost(:\d+)?|([a-z0-9-]+\.)+[a-z]{2,})$/.test(domain)) {
    throw new EnvironmentError(["STORE_DOMAIN: must be a host name without protocol"]);
  }
  return domain;
}

/**
 * Read how long the backend keeps its answers about the catalog.
 *
 * @param env The environment.
 * @returns The seconds of `CATALOG_CACHE_SECONDS`, five minutes when it is empty. 0 keeps none.
 * @throws {EnvironmentError} If it is not a number of seconds.
 */
export function catalogCacheSeconds(env: Env): number {
  const text = env.CATALOG_CACHE_SECONDS?.trim();
  if (!text) return CATALOG_CACHE_SECONDS;
  if (!/^\d{1,9}$/.test(text)) {
    throw new EnvironmentError(["CATALOG_CACHE_SECONDS: must be a number of seconds"]);
  }
  return Number(text);
}

/**
 * Get the address of the database, for the backend.
 *
 * @param address The one of the environment, if any.
 * @returns It, or the one that `npm run services` starts.
 */
export function databaseUrl(address: string | undefined): string {
  if (!address) return LOCAL_DATABASE_URL;
  const url = new URL(address);
  // `require` means "encrypted" for PostgreSQL, whose tools make the backups. The driver of Node
  // also refuses a certificate that no public authority signed, which most providers have.
  if (url.searchParams.get("sslmode") === "require") url.searchParams.set("uselibpqcompat", "true");
  return url.href;
}

/** What the server says about the store. Everything else is in the database. */
export interface Environment {
  domain: string;
  databaseUrl: string;
  redisUrl: string | undefined;
  cacheSeconds: number;
  /** The keys that sign the links and encrypt the accounts of the modules. */
  keys: { signing: string; encryption: string };
  adminUrl: string;
  /** The address of the storefront, as the backend reaches it. */
  storefrontUrl: string;
  /** Shared with the storefront: it asks to draw pages again, and passes the limits of requests. */
  storefrontSecret: string | undefined;
  files: { folder: string; url: string } | BucketOptions;
  /** What this process does: answer the requests, do the jobs, or both. */
  mode: "shared" | "server" | "worker";
  port: number;
  /** The folder where the server reads what the admin asks to install. */
  applyFolder: string | undefined;
  logLevel: string;
  isProduction: boolean;
}

/**
 * Read the environment of the store.
 *
 * @param env The variables.
 * @returns What they say.
 * @throws {EnvironmentError} If one is missing or wrong.
 */
export function readEnvironment(env: Env): Environment {
  assertEnvironment(env);
  const domain = storeDomain(env);
  const publicUrl = storeUrl({ identity: { domain } });
  const mode = env.WORKER_MODE;
  return {
    domain,
    databaseUrl: databaseUrl(env.DATABASE_URL),
    redisUrl: env.REDIS_URL || undefined,
    cacheSeconds: catalogCacheSeconds(env),
    keys: { signing: env.MODULER_SIGNING_SECRET!, encryption: env.MODULER_ENCRYPTION_KEY! },
    adminUrl: env.ADMIN_URL || "http://localhost:9000",
    storefrontUrl: env.STOREFRONT_URL || publicUrl,
    storefrontSecret: env.STOREFRONT_REVALIDATE_SECRET || undefined,
    files: env.S3_BUCKET
      ? {
          bucket: env.S3_BUCKET,
          region: env.S3_REGION!,
          endpoint: env.S3_ENDPOINT || `https://s3.${env.S3_REGION}.amazonaws.com`,
          publicUrl: env.S3_FILE_URL!,
          accessKeyId: env.S3_ACCESS_KEY_ID!,
          secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
        }
      : { folder: env.FILES_FOLDER || join(process.cwd(), "static"), url: `${publicUrl}/static` },
    mode: mode === "server" || mode === "worker" ? mode : "shared",
    port: Number(env.PORT) || 9000,
    applyFolder: env.APPLY_FOLDER || undefined,
    logLevel: env.LOG_LEVEL || "info",
    isProduction: env.NODE_ENV === "production",
  };
}

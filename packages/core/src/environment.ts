import { join } from "node:path";
import {
  assertEnvironment,
  catalogCacheSeconds,
  databaseUrl,
  storeDomain,
  storeUrl,
} from "@moduler/config";
import type { BucketOptions } from "./platform/files.js";

type Env = Readonly<Record<string, string | undefined>>;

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

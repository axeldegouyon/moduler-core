import type { InputConfigWithArrayModules } from "@medusajs/framework/types";
import { assertEnvironment, databaseUrl, storeDomain, storeUrl } from "@modulerjs/config";
import { EMAILS_MODULE } from "../modules/emails";
import { SETTINGS_MODULE } from "../modules/settings";
import { SUPPLY_MODULE } from "../modules/supply";
import { JsonLogger, type LoggedError } from "../lib/logger";
import { paymentProviderClass } from "../providers/module-payment/provider";
import { createRegistry, type ModulerPluginOptions, PLUGIN_NAME } from "../runtime";
import type { ModuleRegistry } from "../services/modules/module-registry";

type Env = Readonly<Record<string, string | undefined>>;
type Provider = {
  /** The path of a package, or the provider itself. */
  resolve: string | { services: unknown[] };
  id: string;
  options?: Record<string, unknown>;
};

export interface ModulerMedusaOptions extends Omit<ModulerPluginOptions, "domain"> {
  env?: Env;
  /** Sends an error to the store's error tracker; it holds no personal data. */
  onError?: (error: LoggedError) => void;
}

/**
 * Build the Medusa config of a store. Pass the result to Medusa's `defineConfig`.
 *
 * @param options The modules and the themes of the store, and its error tracker.
 * @returns The input of `defineConfig`.
 * @throws {EnvironmentError} If the environment lacks what a store cannot start without.
 */
export function modulerMedusaConfig(options: ModulerMedusaOptions): InputConfigWithArrayModules {
  const { modules = [], themes, env = process.env, onError } = options;
  // An image is built without any secret; the app that starts from it needs them all.
  const isBuild = process.argv.slice(2).includes("build");
  if (!isBuild) assertEnvironment(env);
  const domain = storeDomain(env);
  const storefront = storeUrl({ identity: { domain } });
  const registry = createRegistry(modules, domain, env);
  const adminUrl = env.ADMIN_URL ?? "http://localhost:9000";
  const redisUrl = env.REDIS_URL;
  const logger = new JsonLogger(env.LOG_LEVEL, undefined, onError);
  const cacheSeconds = env.CATALOG_CACHE_SECONDS ? Number(env.CATALOG_CACHE_SECONDS) : 0;
  const hasCache = Boolean(redisUrl) && cacheSeconds > 0;

  return {
    logger: logger as never,
    projectConfig: {
      databaseUrl: databaseUrl(env.DATABASE_URL),
      ...(redisUrl && { redisUrl }),
      ...(env.WORKER_MODE && { workerMode: env.WORKER_MODE as "shared" | "worker" | "server" }),
      http: {
        storeCors: storefront,
        adminCors: adminUrl,
        authCors: `${storefront},${adminUrl}`,
        jwtSecret: env.JWT_SECRET,
        cookieSecret: env.COOKIE_SECRET,
        // Customers and affiliates sign in with an email link only, so their email is verified.
        authMethodsPerActor: { user: ["emailpass"], customer: [], affiliate: [] },
      },
    },
    // The admin is served by the backend itself, whatever its address.
    admin: { disable: env.DISABLE_ADMIN === "true", backendUrl: "/" },
    plugins: [{ resolve: PLUGIN_NAME, options: { domain, modules, themes } }],
    modules: [
      {
        resolve: "@medusajs/medusa/auth",
        options: {
          providers: [{ resolve: "@medusajs/medusa/auth-emailpass", id: "emailpass" }],
          // Operators must have a second factor; its secrets are encrypted at rest.
          mfa: { encryption_key: env.MODULER_ENCRYPTION_KEY },
        },
      },
      {
        resolve: "@medusajs/medusa/fulfillment",
        dependencies: [SUPPLY_MODULE, SETTINGS_MODULE],
        options: {
          providers: [
            {
              resolve: `${PLUGIN_NAME}/providers/supplier-fulfillment`,
              id: "supplier",
            },
          ],
        },
      },
      {
        resolve: "@medusajs/medusa/file",
        options: { providers: [fileProvider(storefront, env)] },
      },
      {
        resolve: "@medusajs/medusa/payment",
        dependencies: [SETTINGS_MODULE],
        options: { providers: paymentProviders(registry) },
      },
      {
        resolve: "@medusajs/medusa/notification",
        dependencies: [SETTINGS_MODULE, EMAILS_MODULE],
        options: { providers: notificationProviders(registry, themes) },
      },
      { resolve: "@medusajs/medusa/translation" },
      ...(redisUrl ? redisModules(redisUrl, cacheSeconds) : []),
    ],
    // Medusa's switch is for all its queries; the provider of this cache keeps the catalog only.
    featureFlags: { caching: hasCache },
  } as InputConfigWithArrayModules;
}

/**
 * List how a store can be paid. Every payment module is registered, turned on or not: Medusa does
 * it only when it starts, and an operator can turn a module on at any time.
 *
 * @param registry The modules of the store.
 * @returns The providers, besides the one of Medusa for orders without payment.
 */
function paymentProviders(registry: ModuleRegistry): Provider[] {
  return registry
    .list("payment")
    .filter(({ create }) => create)
    .map(({ definition: { name } }) => ({
      resolve: { services: [paymentProviderClass(registry, name)] },
      id: name,
    }));
}

/**
 * Choose where pictures are kept: a bucket when one is set, otherwise the server's disk,
 * whose pictures the storefront serves under `/static`.
 *
 * @param storeUrl The store's address.
 * @param env The environment.
 * @returns The file provider.
 */
function fileProvider(storeUrl: string, env: Env): Provider {
  if (!env.S3_BUCKET) {
    return {
      resolve: "@medusajs/medusa/file-local",
      id: "local",
      options: { backend_url: `${storeUrl}/static` },
    };
  }
  return {
    resolve: "@medusajs/medusa/file-s3",
    id: "s3",
    options: {
      bucket: env.S3_BUCKET,
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      file_url: env.S3_FILE_URL,
      access_key_id: env.S3_ACCESS_KEY_ID,
      secret_access_key: env.S3_SECRET_ACCESS_KEY,
    },
  };
}

/**
 * List how notifications leave Medusa.
 *
 * @param modules The modules of the store.
 * @param themes Its themes, which draw the emails.
 * @returns The feed of the admin, and the emails.
 */
function notificationProviders(
  modules: ModuleRegistry,
  themes: ModulerPluginOptions["themes"],
): Provider[] {
  return [
    {
      resolve: "@medusajs/medusa/notification-local",
      id: "local",
      options: { name: "local", channels: ["feed"] },
    },
    {
      resolve: `${PLUGIN_NAME}/providers/mailer-notification`,
      id: "mailer",
      options: { channels: ["email"], modules, themes },
    },
  ];
}

/**
 * @param redisUrl The address of Redis.
 * @param cacheSeconds How long the cache keeps an entry.
 * @returns The modules that share state through it.
 */
function redisModules(redisUrl: string, cacheSeconds: number) {
  return [
    {
      resolve: "@medusajs/medusa/caching",
      options: {
        ttl: cacheSeconds,
        providers: [
          {
            resolve: `${PLUGIN_NAME}/providers/catalog-cache`,
            id: "catalog-cache",
            is_default: true,
            options: { redisUrl },
          },
        ],
      },
    },
    { resolve: "@medusajs/medusa/event-bus-redis", options: { redisUrl } },
    {
      resolve: "@medusajs/medusa/workflow-engine-redis",
      options: { redis: { redisUrl } },
    },
    {
      resolve: "@medusajs/medusa/locking",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/locking-redis",
            id: "locking-redis",
            is_default: true,
            options: { redisUrl },
          },
        ],
      },
    },
  ];
}

import type { AddressInfo } from "node:net";
import { serve, type ServerType } from "@hono/node-server";
import type { InstalledModule } from "@moduler/contracts";
import type { Redis } from "ioredis";
import type { Kysely } from "kysely";
import type pg from "pg";
import { buildApp } from "./app.js";
import { type Environment, readEnvironment } from "./environment.js";
import { buildFeatures, type Features, jobHandlers, type Platform, tasksOf } from "./features.js";
import type { App } from "./http.js";
import { installedFeatures } from "./kernel/index.js";
import { ModuleRegistry } from "./modules/index.js";
import { Cache } from "./platform/cache.js";
import { Changes } from "./platform/changes.js";
import { openDatabase } from "./platform/database.js";
import { BucketFiles, type FileStore, LocalFiles } from "./platform/files.js";
import { JsonLogger, type LoggedError } from "./platform/logger.js";
import { migrate } from "./migrations/migrate.js";
import { Queue } from "./platform/queue.js";
import { RateLimiter } from "./platform/rate-limit.js";
import { openRedis, RedisAnswers, RedisCounter } from "./platform/redis.js";
import { SETTINGS_CHANNEL, SettingsStore, type StoreState } from "./settings/index.js";
import type { Tables } from "./tables.js";
import type { StoreTheme } from "./themes/index.js";

/** How long a server waits before it listens again, after the database left it. */
const LISTEN_AGAIN_MS = 2_000;
/** How often a server reads the settings without being told: a connection can die in silence. */
const REFRESH_MS = 60_000;

/** What a store is made of, besides what its operators decide. */
export interface CoreOptions {
  /** The variables; those of the process by default. */
  env?: Readonly<Record<string, string | undefined>>;
  /** What is in `local/modules/`. */
  modules?: readonly InstalledModule[];
  /** What is in `local/themes/`. */
  themes?: Readonly<Record<string, StoreTheme>>;
  /** The build of the admin, which has the pages of the modules. Without it there is no admin. */
  adminFolder?: string;
  /** Told about each error, without what is private. */
  onError?: (error: LoggedError) => void;
  /** Where the logs go; the standard output by default. */
  write?: (line: string) => void;
}

/** A store that is open: its database, its services and its HTTP routes. */
export class Core {
  readonly #redis: Redis | null;
  readonly #pool: pg.Pool;
  readonly #isMigrated: boolean;
  #platform!: Platform;
  #features: Features | null = null;
  #state = "";
  #timeZone = "";
  #isWorking = false;
  #listener: pg.PoolClient | null = null;
  #server: ServerType | null = null;
  #closing: Promise<void> | null = null;
  /** The answers to the requests. */
  readonly app: App;

  private constructor(
    readonly environment: Environment,
    options: CoreOptions,
    isMigrated: boolean,
  ) {
    const { databaseUrl, redisUrl, keys } = environment;
    const logger = new JsonLogger(environment.logLevel, options.write, options.onError);
    this.#isMigrated = isMigrated;
    const { db, pool } = openDatabase(databaseUrl, {
      onError: (error) => logger.warn(`The database closed a connection: ${error.message}`),
    });
    this.#pool = pool;
    this.#redis = redisUrl ? openRedis(redisUrl) : null;
    const away = (what: string) => (error: Error) =>
      logger.warn(`${what} until Redis answers: ${error.message}`);
    const cache = new Cache(
      this.#redis && new RedisAnswers(this.#redis),
      environment.cacheSeconds,
      away("The catalog is read in the database"),
    );
    const queue = new Queue({
      url: databaseUrl,
      logger,
      handler: (kind) => jobHandlers(this.features).find((one) => one.kind.name === kind),
      tasks: () => tasksOf(this.features),
    });
    const registry = new ModuleRegistry(options.modules ?? [], environment.domain, keys);
    this.#platform = {
      environment,
      db,
      logger,
      cache,
      queue,
      changes: new Changes({ db, queue, cache }),
      files: filesOf(environment),
      limiter: new RateLimiter(
        this.#redis ? new RedisCounter(this.#redis, keys.signing) : undefined,
        away("The requests of the visitors have no limit"),
      ),
      registry,
      installed: installedFeatures(registry.list()),
      themes: options.themes ?? {},
      settings: new SettingsStore(db, () => this.refresh()),
      features: () => this.features,
    };
    this.app = buildApp(() => this.features, this.#platform, options.adminFolder);
  }

  /**
   * Open a store.
   *
   * @param options What it is made of.
   * @param isMigrated Whether its database already has the tables of this version. By default,
   *   what is missing is created first.
   * @returns The store.
   * @throws {EnvironmentError} If its environment is not complete.
   */
  static async open(options: CoreOptions = {}, isMigrated = false): Promise<Core> {
    const core = new Core(readEnvironment(options.env ?? process.env), options, isMigrated);
    try {
      await core.#open();
      return core;
    } catch (error) {
      await core.close();
      throw error;
    }
  }

  /** The services, with the settings of the moment. A change of the settings builds others. */
  get features(): Features {
    if (!this.#features) throw new Error("The store is not open yet");
    return this.#features;
  }

  /** What every service relies on. */
  get platform(): Platform {
    return this.#platform;
  }

  /** The database, for the tests and the scripts of the store. */
  get db(): Kysely<Tables> {
    return this.#platform.db;
  }

  /**
   * Read the settings again. The services are built again only if one changed.
   *
   * @returns What the operators decided.
   */
  async refresh(): Promise<StoreState> {
    const state = await this.#platform.settings.read();
    const text = JSON.stringify([
      Object.entries(state.settings).sort(),
      state.setup,
      state.modules,
    ]);
    if (text === this.#state) return this.features.state;
    this.#state = text;
    this.#features = buildFeatures(this.#platform, state);
    this.#warnOfSandboxes();
    const { timeZone } = this.#features.config.identity;
    if (this.#isWorking && timeZone !== this.#timeZone) {
      this.#timeZone = timeZone;
      await this.#platform.queue.plan(timeZone);
    }
    return state;
  }

  /** Tell the operator of a real store that a service does nothing, such as emails kept in files. */
  #warnOfSandboxes(): void {
    const { environment, logger, registry } = this.#platform;
    if (!environment.isProduction) return;
    for (const { isSandbox, title, family } of registry.active(this.features.config)) {
      if (isSandbox) logger.warn(`"${title}" (${family}) is for development: it does nothing real`);
    }
  }

  /** Start to do the jobs. */
  async work(): Promise<void> {
    this.#isWorking = true;
    this.#timeZone = this.features.config.identity.timeZone;
    await this.#platform.queue.work(this.#timeZone);
  }

  /**
   * Answer the requests of the network.
   *
   * @param port Where; 0 for any port that is free.
   * @returns The port.
   */
  async listen(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = serve({ fetch: this.app.fetch, port }, (address: AddressInfo) => {
        server.off("error", reject);
        resolve(address.port);
      });
      server.once("error", reject);
      this.#server = server;
    });
  }

  /** Finish what runs, then leave the database and Redis. A second call waits for the first one. */
  close(): Promise<void> {
    this.#closing ??= this.#close();
    return this.#closing;
  }

  /** Does what `close` says. */
  async #close(): Promise<void> {
    const server = this.#server;
    // The requests that it is answering end first; no other one comes.
    if (server) await new Promise((done) => server.close(done));
    this.#listener?.release(true);
    this.#listener = null;
    await this.#platform.queue.close().catch(() => undefined);
    this.#redis?.disconnect();
    await this.#pool.end();
  }

  /** Create what the database lacks, then read the settings and wait for their changes. */
  async #open(): Promise<void> {
    // The first command would fail before the connection is there. Without Redis, the store works.
    await this.#redis?.connect().catch(() => undefined);
    if (!this.#isMigrated) await migrate(this.#platform.db as unknown as Kysely<never>);
    await this.#platform.queue.open();
    await this.refresh();
    await this.features.browsing.prepare();
    await this.#listen();
    this.#poll();
  }

  /** Read the settings from time to time. */
  #poll(): void {
    setTimeout(() => {
      if (this.#closing) return;
      const { logger } = this.#platform;
      void this.refresh()
        .catch((error: Error) => logger.error(error, { doing: "refresh" }))
        .finally(() => this.#poll());
    }, REFRESH_MS).unref();
  }

  /** Hear from the database that another server changed a setting. */
  async #listen(): Promise<void> {
    if (this.#closing) return;
    const { logger } = this.#platform;
    const again = () => {
      this.#listener = null;
      setTimeout(() => void this.#listen(), LISTEN_AGAIN_MS).unref();
    };
    try {
      const client = await this.#pool.connect();
      this.#listener = client;
      client.once("error", (error) => {
        client.release(true);
        logger.warn(`The changes of the settings are not heard any more: ${error.message}`);
        again();
      });
      const refresh = () =>
        this.refresh().catch((error: Error) => logger.error(error, { doing: "refresh" }));
      client.on("notification", () => void refresh());
      await client.query(`listen ${SETTINGS_CHANNEL}`);
      // Something may have changed while nobody listened.
      await refresh();
    } catch (error) {
      if (this.#closing) return;
      logger.warn(`The changes of the settings are not heard: ${(error as Error).message}`);
      again();
    }
  }
}

/** @param environment The environment. @returns Where the pictures go. */
function filesOf({ files }: Environment): FileStore {
  return "bucket" in files ? new BucketFiles(files) : new LocalFiles(files.folder, files.url);
}

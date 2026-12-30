import { type ChildProcess, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { listThemes } from "@moduler/contracts/theme";
import { Redis } from "ioredis";
import { Client } from "pg";
import { commandOf, run } from "./run.ts";
import { openWithSamples } from "./samples.ts";
import { readEnvFile } from "./store-files.ts";

const BACKEND_PORT = 9100;
const STOREFRONT_PORT = 3100;
const START_SECONDS = 90;
/** The last database of Redis, which the store of the developer does not use. */
const REDIS_DATABASE = 15;
/** Says that this database belongs to the tests, also after some that were stopped by force. */
const REDIS_MARK = "moduler-tests";
/** The one that `npm run services` starts, for a store that names no other. */
const LOCAL_DATABASE = "postgres://moduler:moduler@localhost:5442/moduler";
/** Secrets of the store that live as long as the test. */
const SECRETS = [
  "MODULER_SIGNING_SECRET",
  "MODULER_ENCRYPTION_KEY",
  "STOREFRONT_REVALIDATE_SECRET",
];

/** The modules that a store needs to pass the tests, by the names of their folders. */
export const MODULES = [
  "product-physical",
  "affiliates",
  "promotions",
  "reporting",
  "reviews",
  "subscriptions",
];
/** Those that only the tests have. The store receives them for the time of its tests. */
const TEST_MODULES = join(import.meta.dirname, "modules");

export interface TestStoreOptions {
  /** The root of the store, with its packages installed. */
  root: string;
  /** Says what is being done. */
  log: (message: string) => void;
  /** The environment; that of the program by default. */
  env?: Readonly<Record<string, string | undefined>>;
}

/**
 * A store with sample products, on a database and ports of its own, next to the one of the
 * developer. It uses no outside service.
 */
export class TestStore {
  /** The address of the shop. */
  readonly url = `http://localhost:${STOREFRONT_PORT}`;
  /** The address of its admin, and of its backend. */
  readonly adminUrl = `http://localhost:${BACKEND_PORT}`;
  /** Its logs, and what the tests write. */
  readonly folder = mkdtempSync(join(tmpdir(), "moduler-tests-"));
  readonly #root: string;
  readonly #log: TestStoreOptions["log"];
  readonly #database: { server: string; name: string };
  /** Null when the developer works without Redis: the tests then do too. */
  readonly #redis: URL | null;
  readonly #env: NodeJS.ProcessEnv;
  readonly #apps = new Map<string, ChildProcess>();
  #isCreated = false;
  #isRemoved = false;

  /**
   * @param options The store, and who hears of the progress.
   */
  constructor({ root, log, env = process.env }: TestStoreOptions) {
    this.#root = root;
    this.#log = log;
    const file = readEnvFile(join(root, "local/.env"));
    const url = new URL(env.DATABASE_URL || file.DATABASE_URL || LOCAL_DATABASE);
    const name = `${url.pathname.slice(1)}_tests`;
    url.pathname = "/postgres";
    // This database is always there, even before the one of the store is created.
    this.#database = { server: url.href, name };
    url.pathname = `/${name}`;
    const redis = env.REDIS_URL || file.REDIS_URL;
    this.#redis = redis ? new URL(`/${REDIS_DATABASE}`, redis) : null;
    // An empty value hides the one of the store: no email, no payment and no file goes outside.
    const known = { ...readEnvFile(join(root, ".env.example")), ...file };
    this.#env = {
      ...env,
      ...Object.fromEntries(Object.keys(known).map((key) => [key, ""])),
      ...Object.fromEntries(SECRETS.map((key) => [key, randomBytes(32).toString("hex")])),
      DATABASE_URL: url.href,
      REDIS_URL: this.#redis?.href ?? "",
      // The pictures of the samples never reach those of the developer.
      FILES_FOLDER: join(this.folder, "files"),
      PORT: String(BACKEND_PORT),
      ADMIN_URL: this.adminUrl,
      CORE_URL: this.adminUrl,
      STOREFRONT_URL: this.url,
      STORE_DOMAIN: `localhost:${STOREFRONT_PORT}`,
      LOG_LEVEL: "info",
    } as unknown as NodeJS.ProcessEnv;
  }

  /**
   * Build the store, fill its database and start it.
   *
   * @throws If the store lacks a theme or a module that the tests use, Redis has something else at
   *   their place, or a step fails; the message ends with what the step wrote.
   */
  async open(): Promise<void> {
    const missing = MODULES.filter((name) => !existsSync(this.#moduleFolder(name)));
    const names = missing.map((name) => `-m ${name}`);
    if (listThemes(this.#root).length === 0) names.unshift("-t linen");
    if (names.length > 0) {
      throw new Error(
        `The tests need what the store does not have: ./moduler add ${names.join(" ")}`,
      );
    }
    for (const port of [BACKEND_PORT, STOREFRONT_PORT]) {
      if (await isTaken(port)) throw new Error(`Port ${port} is in use: stop what runs on it`);
    }
    await this.#emptyRedis();
    this.#log(`Creating the database ${this.#database.name}`);
    await this.#sql(`drop database if exists "${this.#database.name}" with (force)`);
    await this.#sql(`create database "${this.#database.name}"`);
    this.#isCreated = true;

    this.#log("Building the store, with sample products");
    const backend = join(this.#root, "apps/core");
    for (const name of listFolder(TEST_MODULES)) {
      cpSync(join(TEST_MODULES, name), this.#moduleFolder(name), { recursive: true });
    }
    const next = commandOf(this.#root, "next");
    const storefront = join(this.#root, "apps/storefront");
    this.#forgetPages();
    await Promise.all([
      run([next, "build"], { cwd: storefront, env: this.#env }),
      run([commandOf(this.#root, "@moduler/admin", "moduler-admin"), "build"], {
        ...{ cwd: join(this.#root, "apps/admin"), env: this.#env },
      }),
      openWithSamples(this.#root, this.#env),
    ]);

    this.#log("Starting the store");
    const program = join(backend, "src/main.ts");
    // As at every deployment: it leaves what the operator chose.
    await run([program, "prepare"], { cwd: backend, env: this.#env });
    this.#start("backend", [program, "serve"], backend);
    await this.#answers("backend", `${this.adminUrl}/health`);
    this.#start("storefront", [next, "start", "--port", String(STOREFRONT_PORT)], storefront);
    await this.#answers("storefront", `${this.url}/api/health`);
  }

  /**
   * Stop the store, and delete its data and its pages.
   *
   * @param keepLogs Whether the logs stay, to understand what failed.
   */
  async remove(keepLogs = false): Promise<void> {
    if (this.#isRemoved) return;
    this.#isRemoved = true;
    await Promise.all([...this.#apps.values()].map(stop));
    if (this.#isCreated) {
      await this.#sql(`drop database if exists "${this.#database.name}" with (force)`);
      await this.#emptyRedis();
      this.#forgetPages();
      for (const name of listFolder(TEST_MODULES)) {
        rmSync(this.#moduleFolder(name), { recursive: true, force: true });
      }
    }
    if (!keepLogs) rmSync(this.folder, { recursive: true, force: true });
  }

  /** @param name A module. @returns Where the store has it. */
  #moduleFolder(name: string): string {
    return join(this.#root, "local/modules", name);
  }

  /** Delete the build of the storefront, which keeps the pages it showed, but not that of `next dev`. */
  #forgetPages(): void {
    const build = join(this.#root, "apps/storefront/.next");
    for (const name of listFolder(build).filter((entry) => entry !== "dev")) {
      rmSync(join(build, name), { recursive: true, force: true });
    }
  }

  /** @param statement A statement for the database server. */
  async #sql(statement: string): Promise<void> {
    const client = new Client({ connectionString: this.#database.server });
    try {
      await client.connect();
      await client.query(statement);
    } catch (error) {
      const { host } = new URL(this.#database.server);
      const reason = (error as Error).message || (error as { code?: string }).code;
      throw new Error(`The database server ${host} refused: ${reason}`, { cause: error });
    } finally {
      await client.end().catch(() => undefined);
    }
  }

  /** Empty the database that the tests have in Redis. @throws If it belongs to something else. */
  async #emptyRedis(): Promise<void> {
    if (!this.#redis) return;
    const redis = new Redis(this.#redis.href, {
      lazyConnect: true,
      connectTimeout: 5000,
      retryStrategy: () => null,
    });
    let reason = "";
    redis.on("error", (error: Error) => (reason = error.message));
    try {
      await redis.connect();
      if ((await redis.dbsize()) > 0 && !(await redis.exists(REDIS_MARK))) {
        throw new Error(`its database ${REDIS_DATABASE} is not empty, and the tests need it`);
      }
      await redis.flushdb();
      await redis.set(REDIS_MARK, "1");
    } catch (error) {
      const why = reason || (error as Error).message;
      throw new Error(`Redis ${this.#redis.host} refused: ${why}`, { cause: error });
    } finally {
      redis.disconnect();
    }
  }

  /** @param name The app. @param args Its command. @param cwd Where it runs. */
  #start(name: string, args: string[], cwd: string): void {
    const log = openSync(this.#logOf(name), "w");
    const stdio = ["ignore", log, log] as const;
    this.#apps.set(name, spawn(process.execPath, args, { cwd, env: this.#env, stdio: [...stdio] }));
    closeSync(log);
  }

  /** @param name The app. @param url What it answers once it is ready. */
  async #answers(name: string, url: string): Promise<void> {
    const app = this.#apps.get(name)!;
    for (let second = 0; second < START_SECONDS && app.exitCode === null; second++) {
      const signal = AbortSignal.timeout(5000);
      if (
        await fetch(url, { signal }).then(
          (response) => response.ok,
          () => false,
        )
      )
        return;
      await wait(1000);
    }
    const end = readFileSync(this.#logOf(name), "utf8").trimEnd().split("\n").slice(-20).join("\n");
    throw new Error(`The ${name} did not start\n${end}`);
  }

  #logOf(name: string): string {
    return join(this.folder, `${name}.log`);
  }
}

/** @param folder A folder. @returns The names of what it holds; none when it does not exist. */
function listFolder(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

/** @param app A program. Stop it, by force after five seconds. */
async function stop(app: ChildProcess): Promise<void> {
  if (app.exitCode !== null || app.signalCode !== null) return;
  const closed = new Promise((resolve) => app.once("close", resolve));
  app.kill();
  const force = setTimeout(() => app.kill("SIGKILL"), 5000);
  await closed;
  clearTimeout(force);
}

/** @param port A port of this computer. @returns Whether a program listens on it. */
function isTaken(port: number): Promise<boolean> {
  // Listening answers at once; connecting to a closed port can hang for minutes under WSL.
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(true));
    server.listen(port, () => server.close(() => resolve(false)));
  });
}

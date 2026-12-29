import { createHash, randomBytes } from "node:crypto";
import pg from "pg";
import { openStore } from "./commands/open.js";
import { Core, type CoreOptions } from "./core.js";
import { MIGRATIONS } from "./migrations/index.js";
import type { StoreAnswers } from "./settings/index.js";

export type { StoreAnswers } from "./settings/index.js";
export { openStore } from "./commands/open.js";
export { runCommand } from "./commands/run.js";
export { plainLayout } from "./emails/index.js";
export {
  type ExportReport,
  exportStoreFile,
  importStore,
  importStoreFiles,
  type ImportReport,
} from "./transfer/index.js";

/** The keys of a test store. */
export const TEST_KEYS = {
  MODULER_SIGNING_SECRET: "test-signing-secret-test-signing-secret",
  MODULER_ENCRYPTION_KEY: "test-encryption-key-test-encryption-key",
} as const;

/** The server where the tests create their databases. */
const SERVER = process.env.TEST_DATABASE_URL ?? "postgres://moduler:moduler@localhost:5442/moduler";

/** @param name A database. @returns Its address. */
function addressOf(name: string): string {
  const url = new URL(SERVER);
  url.pathname = `/${name}`;
  return url.href;
}

/** @param work What to ask to the server. */
async function onServer<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: SERVER });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

let template: Promise<string> | null = null;

/**
 * Prepare a database with every table and no row, once for all the tests of this version. The
 * others are copies of it, which takes a few hundredths of a second.
 *
 * @returns Its name.
 */
function prepareTemplate(): Promise<string> {
  const version = createHash("sha256")
    .update(JSON.stringify(MIGRATIONS))
    .digest("hex")
    .slice(0, 12);
  const name = `moduler_test_${version}`;
  template ??= onServer(async (client) => {
    // The files of tests start together: only one of them creates it.
    await client.query("select pg_advisory_lock(7466)");
    const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [name]);
    if (rowCount) return name;
    const draft = `${name}_draft`;
    await client.query(`drop database if exists "${draft}" with (force)`);
    await client.query(`create database "${draft}"`);
    const core = await Core.open({ env: { ...TEST_KEYS, DATABASE_URL: addressOf(draft) } });
    await core.close();
    await client.query(`alter database "${draft}" rename to "${name}"`);
    return name;
  });
  return template;
}

/** A store of a test, on a database of its own. */
export interface TestCore {
  core: Core;
  /** Opens another server on the same database. */
  another(options?: CoreOptions): Promise<Core>;
  /** Close everything and drop the database. */
  close(): Promise<void>;
}

/**
 * Open a store on an empty database.
 *
 * @param options What it is made of. Its errors are thrown by `run()` of the queue, and written
 *   nowhere by default.
 * @param answers What its operator says when they open it.
 * @returns The store.
 */
export async function openTestCore(
  options: CoreOptions = {},
  answers: StoreAnswers = {},
): Promise<TestCore> {
  const source = await prepareTemplate();
  const name = `${source}_${randomBytes(6).toString("hex")}`;
  await onServer((client) => client.query(`create database "${name}" template "${source}"`));
  const opened: Core[] = [];
  const another = async (more: CoreOptions = {}) => {
    const all = { ...options, ...more };
    const env = { ...TEST_KEYS, DATABASE_URL: addressOf(name), ...options.env, ...more.env };
    const core = await Core.open({ write: () => undefined, ...all, env }, true);
    opened.push(core);
    return core;
  };
  const core = await another();
  await openStore(core, answers);
  return {
    core,
    another,
    close: async () => {
      await Promise.all(opened.map((one) => one.close()));
      await onServer((client) => client.query(`drop database "${name}" with (force)`));
    },
  };
}

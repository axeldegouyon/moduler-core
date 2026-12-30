import { join, resolve } from "node:path";
import { loadSamples } from "./samples.ts";
import { runChecks } from "./run-checks.ts";
import { TestStore } from "./test-store.ts";

const HELP = `Tests a whole store: a purchase, a withdrawal, accessibility, performance.

Usage, from this repository:
  npm run browser -w tests -- <store>             build the store of this folder, start it on a
                                                  database of its own with sample products, test it
                                                  in a browser, then remove everything
  npm run browser -w tests -- <store> samples     add the sample products to your own development
                                                  store, if it is empty

The folder is the one of the template, ../moduler by default.

With STORE_URL, the tests run on a store that is already open and has the sample products.
The database server is the one of DATABASE_URL, in local/.env or in the environment; without it,
the one that npm run services starts. Redis is the one of REDIS_URL, whose database 15 is for the
tests; without it, they run without Redis.`;

const [folder = join(import.meta.dirname, "../../../moduler"), command = "test"] =
  process.argv.slice(2);
// npm runs this in its own folder: the path is the one of who typed the command.
const root = resolve(process.env.INIT_CWD ?? process.cwd(), folder);

/** Run the tests on a store of their own, which never outlives them. */
async function test(): Promise<boolean> {
  const { STORE_URL } = process.env;
  if (STORE_URL) return runChecks(STORE_URL, root);
  const store = new TestStore({ root, log: console.log });
  const stop = () => void store.remove().finally(() => process.exit(130));
  process.once("SIGINT", stop).once("SIGTERM", stop);
  let hasPassed = false;
  try {
    await store.open();
    hasPassed = await runChecks(store.url, root, {
      adminUrl: store.adminUrl,
      results: join(store.folder, "results"),
    });
  } finally {
    await store.remove(!hasPassed);
    if (!hasPassed) console.log(`The logs and the traces are in ${store.folder}`);
  }
  return hasPassed;
}

try {
  if (command === "test") process.exitCode = (await test()) ? 0 : 1;
  else if (command === "samples") {
    console.log(`Sample products: ${await loadSamples(root)}`);
  } else console.log(HELP);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}

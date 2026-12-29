#!/usr/bin/env node
import { join } from "node:path";
import { loadSamples } from "./samples.js";
import { runChecks } from "./run-checks.js";
import { TestStore } from "./test-store.js";

const HELP = `Tests a whole store: a purchase, a withdrawal, accessibility, performance.

Usage, from the root of the store:
  store-testkit             build the store, start it on a database of its own with sample
                            products, test it in a browser, then remove everything
  store-testkit samples     add the sample products to your own development store, if it is empty

With STORE_URL, the tests run on a store that is already open and has the sample products.
The database server is the one of DATABASE_URL, in local/.env or in the environment; without it,
the one that npm run services starts. Redis is the one of REDIS_URL, whose database 15 is for the
tests; without it, they run without Redis.`;

const root = process.cwd();
const [command = "test"] = process.argv.slice(2);

/** Run the tests on a store of their own, which never outlives them. */
async function test(): Promise<boolean> {
  const { STORE_URL } = process.env;
  if (STORE_URL) return runChecks(STORE_URL);
  const store = new TestStore({ root, log: console.log });
  const stop = () => void store.remove().finally(() => process.exit(130));
  process.once("SIGINT", stop).once("SIGTERM", stop);
  let hasPassed = false;
  try {
    await store.open();
    hasPassed = await runChecks(store.url, join(store.folder, "results"));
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

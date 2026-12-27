/**
 * Publish the built packages to a registry on this machine, so that a store can install them
 * before a release. Start it first with `npm run registry`.
 *
 * Usage: npm run publish:local [-- <folder of another package, such as a theme> …]
 */
import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const REGISTRY = process.env.LOCAL_REGISTRY ?? "http://localhost:4873";
/** npm mostly waits: a few at once take a fraction of the time. */
const AT_ONCE = 6;
const root = join(import.meta.dirname, "..", "packages");
const folders = [
  ...readdirSync(root).map((folder) => join(root, folder)),
  ...process.argv.slice(2).map((folder) => resolve(folder)),
];
const auth = `--//${new URL(REGISTRY).host}/:_authToken=${await createUser()}`;

/** @returns The token of a throwaway user, because npm publishes for a user only. */
async function createUser() {
  const name = `local-${Date.now()}`;
  const response = await fetch(`${REGISTRY}/-/user/org.couchdb.user:${name}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, password: crypto.randomUUID() }),
  });
  if (!response.ok) throw new Error(`The local registry refused a user (${response.status})`);
  return (await response.json()).token;
}

const run = promisify(execFile);

/** @param directory A package. Publish it, in place of the same version. */
async function publish(directory) {
  const { name, version } = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
  const npm = (...args) =>
    run("npm", [...args, `--registry=${REGISTRY}`, auth], { cwd: directory });
  // The same version is replaced, because it changes until it is really released. It may never
  // have been published here.
  await npm("unpublish", `${name}@${version}`, "--force").catch(() => undefined);
  await npm("publish", "--tag=latest", "--loglevel=error");
  console.log(`+ ${name}@${version}`);
}

const waiting = [...folders];
const work = async () => {
  for (let folder = waiting.shift(); folder; folder = waiting.shift()) await publish(folder);
};
await Promise.all(Array.from({ length: AT_ONCE }, work));

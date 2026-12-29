import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openTestCore, TEST_KEYS, type TestCore } from "../testing.js";
import { main } from "./main.js";

const EMAIL = "owner@example.com";

let test: TestCore;
let root = "";
let said = "";
beforeEach(async () => {
  test = await openTestCore();
  root = await mkdtemp(join(tmpdir(), "store-"));
  said = "";
  const env = { ...TEST_KEYS, DATABASE_URL: test.core.environment.databaseUrl, LOG_LEVEL: "error" };
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, "write").mockImplementation((text) => Boolean((said += String(text))));
  }
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  await test?.close();
  await rm(root, { recursive: true, force: true });
});

/** Runs the program of the store, as its container does. */
const run = (name: string) => main(name, { root });

it("prepares a store at each deployment, without a change to what an operator decided", async () => {
  const { settings } = test.core.features;
  await settings.change({ "identity.name": "Clay & Co" }, "operator");
  vi.stubEnv("MODULER_STORE_NAME", "Another name");
  await run("prepare");
  expect(said).toContain("The store is ready");
  await test.core.refresh();
  expect(test.core.features.config.identity.name).toBe("Clay & Co");
});

it("creates the owner once, and says why it refuses one", async () => {
  vi.stubEnv("OPERATOR_EMAIL", EMAIL);
  vi.stubEnv("OPERATOR_PASSWORD", "short");
  await run("operator");
  expect(process.exitCode).toBe(1);
  expect(said).toMatch(/password/i);
  expect(await test.core.features.operators.hasOwner()).toBe(false);
  vi.stubEnv("OPERATOR_PASSWORD", "a password that is long enough");
  await run("operator");
  await run("operator");
  expect(said).toContain(`${EMAIL} can open the admin`);
  expect(said).toContain(`${EMAIL} has an account already`);
});

it("refuses a name that it does not know", async () => {
  await expect(run("dance")).rejects.toThrow(/not "dance"/);
});

it("answers on its port until it is told to stop", async () => {
  // A port that was free an instant ago.
  const other = await test.another();
  const port = await other.listen(0);
  await other.close();
  vi.stubEnv("PORT", String(port));
  const exit = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
  await run("serve");
  const health = () => fetch(`http://localhost:${port}/health`);
  expect((await health()).status).toBe(200);
  process.emit("SIGTERM");
  await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0), 10_000);
  await expect(health()).rejects.toThrow();
});

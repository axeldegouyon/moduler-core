import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Redis } from "ioredis";
import { sql } from "kysely";
import { afterEach, expect, it, vi } from "vitest";
import { expireTags, touch } from "./platform/changes.js";
import { defineJob } from "./platform/queue.js";
import { openTestCore, type TestCore } from "./testing.js";

const REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379";

const open: TestCore[] = [];
/** Opens a store that closes after the test. */
const store = async (...options: Parameters<typeof openTestCore>) => {
  const test = await openTestCore(...options);
  open.push(test);
  return test;
};
afterEach(async () => {
  await Promise.all(open.splice(0).map((test) => test.close()));
});

it("opens an empty store in less than two seconds", async () => {
  await store();
  const start = performance.now();
  const { core } = await store();
  expect(performance.now() - start).toBeLessThan(2_000);
  expect((await core.app.request("/health")).status).toBe(200);
  expect((await core.app.request("/nowhere")).status).toBe(404);
  expect(core.features.config.identity.name).toBe("Sample Store");
});

it("hears that another server changed a setting", async () => {
  const { core, another } = await store();
  const other = await another();
  await core.features.settings.change({ "returns.windowDays": 30 }, "operator");
  expect(core.features.config.returns.windowDays).toBe(30);
  await vi.waitFor(() => expect(other.features.config.returns.windowDays).toBe(30));
});

it("warns a store in production that its emails stay in files", async () => {
  const lines: string[] = [];
  const write = (line: string) => void lines.push(line);
  const warnings = () => lines.filter((line) => line.includes("does nothing real"));
  const { core } = await store({ env: { NODE_ENV: "production" }, write });
  await core.features.modules.turn("local/modules/email-none", true, null);
  expect(warnings()).toEqual([]);
  await core.features.modules.turn("local/modules/email-sandbox", true, null);
  expect(warnings()).toHaveLength(1);
});

it("does a job only if the change that asks for it succeeds", async () => {
  const { core } = await store();
  const { changes, queue, db } = core.platform;
  const { emails } = core.features;
  const email = (key: string) => ({
    template: "operator_alert" as const,
    to: "Someone@Example.com",
    locale: "en",
    idempotencyKey: key,
    data: { title: "Title", description: "Text" },
  });
  await expect(
    changes.run(async (transaction) => {
      await emails.send(transaction, email("lost"));
      throw new Error("The change fails");
    }),
  ).rejects.toThrow("The change fails");
  await changes.run((transaction) => emails.send(transaction, email("sent")));
  await changes.run((transaction) => emails.send(transaction, email("sent")));
  expect(await queue.drain()).toBe(0);
  const rows = await db.selectFrom("email_log").selectAll().execute();
  expect(rows).toMatchObject([
    { idempotency_key: "sent", recipient: "someone@example.com", status: "SENT", data: {} },
  ]);
});

it("tries a job again later, and says when it gives up", async () => {
  const { core } = await store();
  const { queue, db } = core.platform;
  const unknown = defineJob<{ id: string }>("unknown", { tries: 3 });
  await queue.send(db, unknown, { id: "1" });
  expect(await queue.drain()).toBe(1);
  expect(await queue.drain()).toBe(0);
  expect(await queue.drain(true)).toBe(1);
  expect(await queue.drain(true)).toBe(1);
  expect(await queue.drain(true)).toBe(0);
});

it("never gives an old answer after a change, even to a reader who was slow", async () => {
  const { core } = await store({ env: { REDIS_URL } });
  const { cache, changes, db, queue } = core.platform;
  const tag = randomUUID();
  await sql`create table price (amount integer)`.execute(db);
  await sql`insert into price values (10)`.execute(db);
  let slow: Promise<unknown> = Promise.resolve();
  const read = () =>
    cache.read([tag], "price", async () => {
      const { rows } = await sql<{ amount: number }>`select amount from price`.execute(db);
      await slow;
      return rows[0]!.amount;
    });
  await vi.waitFor(async () => {
    await cache.expire([tag]);
  });
  let release!: () => void;
  slow = new Promise<void>((resolve) => (release = resolve));
  const slowReader = read();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await changes.run(async (transaction) => {
    await sql`update price set amount = 12`.execute(transaction);
    touch(transaction, tag);
  });
  release();
  expect(await slowReader).toBe(10);
  expect(await read()).toBe(12);
  await sql`update price set amount = 13`.execute(db);
  expect(await read()).toBe(12);
  // The job repeats it, for a server that stopped right after the change.
  await queue.send(db, expireTags, { tags: [tag] });
  await queue.drain();
  expect(await read()).toBe(13);
});

it("reads once what many ask at the same time", async () => {
  const { core } = await store({ env: { REDIS_URL } });
  const { cache } = core.platform;
  const tag = randomUUID();
  await vi.waitFor(() => cache.expire([tag]));
  const load = vi.fn(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    return { at: new Date(0) };
  });
  const answers = await Promise.all(Array.from({ length: 20 }, () => cache.read([tag], "a", load)));
  expect(load).toHaveBeenCalledTimes(1);
  // Whether it was kept or not, an answer is the same.
  expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
  expect(answers[0]).toEqual({ at: "1970-01-01T00:00:00.000Z" });
});

it("answers while Redis is stopped", async () => {
  const { core } = await store({ env: { REDIS_URL: "redis://localhost:1" } });
  const { cache, changes, limiter } = core.platform;
  const start = performance.now();
  for (let index = 0; index < 50; index++) {
    expect(await cache.read(["a"], "key", async () => index)).toBe(index);
    expect(await limiter.accept("visitor", 1)).toBe(true);
  }
  await changes.run(async (transaction) => touch(transaction, "a"));
  expect(performance.now() - start).toBeLessThan(1_000);
});

it("counts the requests of a visitor on every server", async () => {
  const { core, another } = await store({ env: { REDIS_URL } });
  const other = await another();
  const key = randomUUID();
  await vi.waitFor(() => core.platform.cache.expire(["ready"]));
  await vi.waitFor(() => other.platform.cache.expire(["ready"]));
  expect(await core.platform.limiter.accept(key, 2)).toBe(true);
  expect(await other.platform.limiter.accept(key, 2)).toBe(true);
  expect(await core.platform.limiter.accept(key, 2)).toBe(false);
  const redis = new Redis(REDIS_URL);
  expect((await redis.keys("moduler:limit:*")).some((name) => name.includes(key))).toBe(false);
  redis.disconnect();
});

it("answers the storefront, and limits everybody else", async () => {
  const folder = await mkdtemp(join(tmpdir(), "moduler-files-"));
  const secret = "s".repeat(40);
  // A key of its own: the tests of a minute share one Redis, which counts by this key.
  const MODULER_SIGNING_SECRET = randomUUID();
  const env = {
    ...{ REDIS_URL, FILES_FOLDER: folder, MODULER_SIGNING_SECRET },
    STOREFRONT_REVALIDATE_SECRET: secret,
  };
  const { core } = await store({ env }, { settings: { "security.requestsPerMinute": 1 } });
  await vi.waitFor(() => core.platform.cache.expire(["ready"]));
  const get = (path: string, headers: Record<string, string> = {}) =>
    core.app.request(path, { headers: { "x-forwarded-for": "2001:db8::1", ...headers } });
  expect(await (await get("/store/products?limit=2")).json()).toEqual({ products: [], count: 0 });
  expect(await (await get("/store/products?limit=0")).json()).toEqual({
    type: "invalid",
    message: "Invalid request: limit: too_small",
  });
  expect((await get("/store/products/prod_unknown")).status).toBe(404);
  expect(await (await get("/store/addresses/products/unknown")).json()).toEqual({ found: null });
  const answers = await Promise.all(Array.from({ length: 30 }, () => get("/store/categories")));
  expect(answers.filter(({ status }) => status === 429).length).toBeGreaterThan(9);
  // Its neighbour of the same network is counted with it, the storefront is not.
  const neighbour = { "x-forwarded-for": "2001:db8::2" };
  expect((await get("/store/categories", neighbour)).status).toBe(429);
  expect((await get("/store/categories", { "x-forwarded-for": "2001:db9::2" })).status).toBe(200);
  expect((await get("/store/categories", { "x-moduler-storefront": secret })).status).toBe(200);
  const url = await core.platform.files.save("media/a.webp", Buffer.from("picture"), "image/webp");
  const picture = await get(new URL(url).pathname);
  expect(picture.headers.get("content-type")).toBe("image/webp");
  expect(await picture.text()).toBe("picture");
  expect((await get("/static/../package.json")).status).toBe(404);
  await rm(folder, { recursive: true });
});

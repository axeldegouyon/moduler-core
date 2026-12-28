import { randomUUID } from "node:crypto";
import { createServer, type Server, type Socket } from "node:net";
import { openRedis, RedisCounter } from "../redis-counter";

const REDIS_URL = process.env.TEST_REDIS_URL ?? "redis://localhost:6379";

describe("the counts in Redis", () => {
  const connections: ReturnType<typeof openRedis>[] = [];
  const open = (url = REDIS_URL) => {
    const redis = openRedis(url);
    connections.push(redis);
    return redis;
  };
  afterEach(() => connections.splice(0).forEach((redis) => redis.disconnect()));

  it("are shared by several backends of one store, each one opening its own connection", async () => {
    const [one, other] = [open(), open()].map((redis) => new RedisCounter(redis, "a secret"));
    const key = `sign-in:${randomUUID()}`;
    const counts = await Promise.all(
      Array.from({ length: 20 }, (_, index) => (index % 2 ? one! : other!).count(key)),
    );
    expect(counts.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("end after a minute, and never show who is counted", async () => {
    const redis = open();
    const counter = new RedisCounter(redis, randomUUID());
    const before = await redis.keys("*");
    expect(await counter.count("sign-in:203.0.113.9")).toBe(1);
    expect(await counter.count("sign-in:203.0.113.9")).toBe(2);
    const added = (await redis.keys("*")).filter((key) => !before.includes(key));
    expect(added).toEqual([expect.stringMatching(/^moduler:limit:[\w-]{43}$/)]);
    const left = await redis.pttl(added[0]!);
    expect(left).toBeGreaterThan(50_000);
    expect(left).toBeLessThanOrEqual(60_000);
  });

  it("fail quickly when nothing listens, or when what listens does not answer", async () => {
    const sockets: Socket[] = [];
    const silent: Server = createServer((socket) => void sockets.push(socket));
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const { port } = silent.address() as { port: number };
    try {
      for (const url of ["redis://127.0.0.1:1", `redis://127.0.0.1:${port}`]) {
        const start = Date.now();
        await expect(new RedisCounter(open(url), "a secret").count("a")).rejects.toThrow();
        expect(Date.now() - start).toBeLessThan(2000);
      }
    } finally {
      sockets.forEach((socket) => socket.destroy());
      silent.close();
    }
  });
});

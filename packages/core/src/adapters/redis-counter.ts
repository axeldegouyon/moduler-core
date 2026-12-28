import { createHmac } from "node:crypto";
import { Redis } from "ioredis";
import { deriveKey } from "../lib/crypto";
import type { RequestCounter } from "../lib/rate-limit";

/** How long a count lasts, from the first request. */
const WINDOW_MS = 60_000;
/** The longest that a request waits for Redis. */
const PATIENCE_MS = 500;

/** In one step, so that a count never stays without an end. */
const COUNT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return count
`;

/**
 * Prepare the connection of the counts. It opens at the first one: the worker and the scripts never
 * count anything.
 *
 * @param url The address of Redis.
 * @returns The connection.
 */
export function openRedis(url: string): Redis {
  const redis = new Redis(url, {
    connectionName: "moduler-rate-limit",
    lazyConnect: true,
    connectTimeout: PATIENCE_MS,
    commandTimeout: PATIENCE_MS,
    maxRetriesPerRequest: 1,
  });
  // Each count that fails says why. Without a listener, each new attempt would fill the logs too.
  redis.on("error", () => undefined);
  return redis;
}

/** Counts the requests that several backends receive. */
export class RedisCounter implements RequestCounter {
  readonly #redis: Pick<Redis, "eval">;
  readonly #secret: Buffer;

  /** @param redis The connection. @param signingSecret The store's signing secret. */
  constructor(redis: Pick<Redis, "eval">, signingSecret: string) {
    this.#redis = redis;
    this.#secret = deriveKey(signingSecret, "rate-limit");
  }

  /** @inheritdoc */
  async count(key: string): Promise<number> {
    // Redis writes on the disk: the address of a visitor must not be readable there.
    const hash = createHmac("sha256", this.#secret).update(key).digest("base64url");
    return Number(await this.#redis.eval(COUNT, 1, `moduler:limit:${hash}`, WINDOW_MS));
  }
}

import { createHmac, randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import { deriveKey } from "./crypto.js";
import type { RequestCounter } from "./rate-limit.js";

/** How long a count of requests lasts, from the first one. */
const WINDOW_MS = 60_000;
/** The longest that a request waits for Redis. */
const PATIENCE_MS = 250;

/** In one step, so that a count never stays without an end. */
const COUNT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return count
`;

/**
 * Reads the version of each tag, then the answer that was kept for these versions. A tag that Redis
 * forgot gets a new version, never a former one: an old answer cannot come back. No two tags share
 * a version, or the pages of two products could have the same key.
 */
const READ = `
local versions = {}
for index, tag in ipairs(KEYS) do
  local version = redis.call('GET', tag)
  if not version then
    version = ARGV[2] .. index
    redis.call('SET', tag, version)
  end
  versions[index] = version
end
local key = ARGV[1] .. ':' .. table.concat(versions, ':')
return { key, redis.call('GET', key) }
`;

/**
 * Prepare the connection to Redis. It opens with the store, or at the first command.
 *
 * @param url The address of Redis.
 * @returns The connection. While Redis is away, its commands fail at once instead of waiting.
 */
export function openRedis(url: string): Redis {
  const redis = new Redis(url, {
    connectionName: "moduler",
    lazyConnect: true,
    connectTimeout: 2_000,
    commandTimeout: PATIENCE_MS,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    retryStrategy: (attempts) => Math.min(attempts * 200, 2_000),
  });
  // Each command that fails says why. Without a listener, each new attempt would fill the logs too.
  redis.on("error", () => undefined);
  return redis;
}

/** Where the answers of the catalog are kept. */
export interface AnswerStore {
  /** @returns The key of the answer for the present versions of the tags, and the answer if it is there. */
  read(tags: readonly string[], key: string): Promise<{ key: string; answer: string | null }>;
  write(key: string, answer: string, seconds: number): Promise<void>;
  /** Give the tags a new version. */
  expire(tags: readonly string[]): Promise<void>;
}

/** Keeps the answers in Redis, for every server of the store. */
export class RedisAnswers implements AnswerStore {
  /** @param redis The connection. */
  constructor(private readonly redis: Redis) {}

  /** @inheritdoc */
  async read(tags: readonly string[], key: string) {
    const [full, answer] = (await this.redis.eval(
      READ,
      tags.length,
      ...tags.map(tagKey),
      `moduler:answer:${key}`,
      randomUUID(),
    )) as [string, string | null];
    return { key: full, answer };
  }

  /** @inheritdoc */
  async write(key: string, answer: string, seconds: number): Promise<void> {
    await this.redis.set(key, answer, "EX", seconds);
  }

  /** @inheritdoc */
  async expire(tags: readonly string[]): Promise<void> {
    if (tags.length === 0) return;
    await this.redis.mset(tags.flatMap((tag) => [tagKey(tag), randomUUID()]));
  }
}

/** @param tag A tag. @returns Where its version is. */
const tagKey = (tag: string) => `moduler:tag:${tag}`;

/** Counts the requests that several servers receive. */
export class RedisCounter implements RequestCounter {
  readonly #secret: Buffer;

  /** @param redis The connection. @param signingSecret The store's signing secret. */
  constructor(
    private readonly redis: Pick<Redis, "eval">,
    signingSecret: string,
  ) {
    this.#secret = deriveKey(signingSecret, "rate-limit");
  }

  /** @inheritdoc */
  async count(key: string): Promise<number> {
    // Redis may write on the disk: the address of a visitor must not be readable there.
    const hash = createHmac("sha256", this.#secret).update(key).digest("base64url");
    return Number(await this.redis.eval(COUNT, 1, `moduler:limit:${hash}`, WINDOW_MS));
  }
}

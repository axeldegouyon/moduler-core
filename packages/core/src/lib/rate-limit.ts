/** How long a count lasts, from the first request. */
export const WINDOW_MS = 60_000;
const MAX_KEYS = 50_000;

/** Counts requests in windows of one minute. */
export interface RequestCounter {
  /**
   * Count a request.
   *
   * @param key Who makes the request, and which limit it uses.
   * @returns How many this key made in its minute, this one included.
   */
  count(key: string): Promise<number>;
}

/** Counts in this process only. */
export class MemoryCounter implements RequestCounter {
  readonly #windows = new Map<string, { startedAt: number; count: number }>();

  /** @inheritdoc */
  async count(key: string): Promise<number> {
    const now = Date.now();
    const window = this.#windows.get(key);
    if (window && now - window.startedAt < WINDOW_MS) return ++window.count;
    if (this.#windows.size >= MAX_KEYS) this.#discardExpired(now);
    this.#windows.set(key, { startedAt: now, count: 1 });
    return 1;
  }

  /**
   * Free the memory of past windows, or of every window during a flood of new addresses.
   *
   * @param now The current time.
   */
  #discardExpired(now: number): void {
    for (const [key, window] of this.#windows) {
      if (now - window.startedAt >= WINDOW_MS) this.#windows.delete(key);
    }
    if (this.#windows.size >= MAX_KEYS) this.#windows.clear();
  }
}

/**
 * Tells who makes too many requests. Several backends share their counts through Redis. While it
 * does not answer, or without it in development, each one counts by itself.
 */
export class RateLimiter {
  readonly #memory = new MemoryCounter();
  #isShared = true;

  /**
   * @param shared What the backends share, if anything.
   * @param onFailure Told once why it stopped answering, until it answers again.
   */
  constructor(
    private readonly shared?: RequestCounter,
    private readonly onFailure: (error: Error) => void = () => undefined,
  ) {}

  /**
   * Count a request.
   *
   * @param key Who makes the request, and which limit it uses.
   * @param limit How many requests a minute are accepted.
   * @returns False when the limit is exceeded.
   */
  async accept(key: string, limit: number): Promise<boolean> {
    return (await this.#count(key)) <= limit;
  }

  /** @param key What is counted. @returns The count of all the backends, or of this one. */
  async #count(key: string): Promise<number> {
    if (!this.shared) return this.#memory.count(key);
    try {
      const count = await this.shared.count(key);
      this.#isShared = true;
      return count;
    } catch (error) {
      if (this.#isShared) this.onFailure(error as Error);
      this.#isShared = false;
      return this.#memory.count(key);
    }
  }
}

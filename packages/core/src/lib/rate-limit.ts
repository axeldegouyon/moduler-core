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

/**
 * Tells who makes too many requests. While the counts do not answer, every request passes: a store
 * that sells without this limit is better than one that is closed.
 */
export class RateLimiter {
  #isCounting = true;

  /**
   * @param counter What counts; without it, in development, there is no limit.
   * @param onFailure Told once why it stopped answering, until it answers again.
   */
  constructor(
    private readonly counter?: RequestCounter,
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
    if (!this.counter) return true;
    try {
      const count = await this.counter.count(key);
      this.#isCounting = true;
      return count <= limit;
    } catch (error) {
      if (this.#isCounting) this.onFailure(error as Error);
      this.#isCounting = false;
      return true;
    }
  }
}

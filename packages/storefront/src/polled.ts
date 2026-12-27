/** How long an answer is used before it is read again. */
const FRESH_MS = 10_000;
/** Past this age, which only a quiet store reaches, the answer is read before it is used. */
const STALE_MS = 60_000;
/** A visitor never waits longer than this. */
const TIMEOUT_MS = 2_000;

/** Where the backend is reached from the storefront's server. */
export interface BackendSource {
  backendUrl: string;
  /** The storefront's key, or how to read it once the store has been seeded. */
  publishableKey: string | (() => string);
}

/**
 * Keeps an answer of the backend for what runs before every page. On a busy store nobody waits for
 * it: it is read again behind a visit. When the backend does not answer, the last one stays.
 */
export class Polled<Value> {
  #value: Value | null = null;
  #readAt = 0;
  #reading: Promise<void> | null = null;

  /**
   * @param source Where the backend is.
   * @param path The route.
   * @param read Makes the value from the JSON of the answer.
   * @param now The time, for tests.
   */
  constructor(
    private readonly source: BackendSource,
    private readonly path: string,
    private readonly read: (answer: unknown) => Value,
    private readonly now: () => number = Date.now,
  ) {}

  /** @returns The last answer; null when the backend has never given one. */
  async get(): Promise<Value | null> {
    const age = this.now() - this.#readAt;
    if (age > FRESH_MS || this.#value === null) {
      this.#reading ??= this.refresh().finally(() => (this.#reading = null));
      if (age > STALE_MS || this.#value === null) await this.#reading;
    }
    return this.#value;
  }

  private async refresh(): Promise<void> {
    const { backendUrl, publishableKey: key } = this.source;
    try {
      const response = await fetch(`${backendUrl}${this.path}`, {
        headers: { "x-publishable-api-key": typeof key === "string" ? key : key() },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
      if (response.ok) this.#value = this.read(await response.json());
    } catch {
      // The backend restarts, or the store is not ready: the next visit asks again.
    } finally {
      this.#readAt = this.now();
    }
  }
}

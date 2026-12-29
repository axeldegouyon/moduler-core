import type { AnswerStore } from "./redis.js";

/** How long the store reads the database alone after Redis failed. */
const PAUSE_MS = 1_000;

/**
 * Keeps the answers that are the same for everybody: products, lists, searches, categories, pages
 * and reviews. Carts, orders, customers, and the stock and the prices of a checkout never go
 * through it.
 */
export class Cache {
  readonly #loading = new Map<string, Promise<unknown>>();
  #pausedUntil = 0;
  #isWorking = true;

  /**
   * @param store Where the answers are; without it, nothing is kept.
   * @param seconds How long an answer lasts when nothing says that it changed.
   * @param onFailure Told once why the store stopped answering, until it answers again.
   */
  constructor(
    private readonly store: AnswerStore | null,
    private readonly seconds: number,
    private readonly onFailure: (error: Error) => void = () => undefined,
  ) {}

  /**
   * Read an answer, from the database when it is not kept yet.
   *
   * @param tags What it is about. When one of them changes, the answer is read again.
   * @param key What tells it from the other answers, with the language and the currency.
   * @param load Reads it in the database.
   * @returns The answer. It went through JSON: a date is a text.
   */
  async read<T>(tags: readonly string[], key: string, load: () => Promise<T>): Promise<T> {
    const { store } = this;
    if (!store || this.seconds === 0 || Date.now() < this.#pausedUntil) return load();
    // The versions are read before the database, so a slow answer is kept under the old ones.
    const found = await this.#try(() => store.read(tags, key));
    if (!found) return load();
    if (found.answer !== null) return JSON.parse(found.answer) as T;
    const known = this.#loading.get(found.key);
    if (known) return known as Promise<T>;
    const loading = load()
      .then(async (answer) => {
        const text = JSON.stringify(answer ?? null);
        await this.#try(() => store.write(found.key, text, this.seconds));
        // The same dates as an answer that was kept.
        return JSON.parse(text) as T;
      })
      .finally(() => this.#loading.delete(found.key));
    this.#loading.set(found.key, loading);
    return loading;
  }

  /**
   * Forget what is about some tags.
   *
   * @param tags The tags.
   * @throws When Redis does not answer: the job that asks for it tries again.
   */
  async expire(tags: readonly string[]): Promise<void> {
    await this.store?.expire(tags);
  }

  /** @param work A call to Redis. @returns Its answer, or null when it failed. */
  async #try<T>(work: () => Promise<T>): Promise<T | null> {
    try {
      const answer = await work();
      this.#isWorking = true;
      return answer;
    } catch (error) {
      this.#pausedUntil = Date.now() + PAUSE_MS;
      if (this.#isWorking) this.onFailure(error as Error);
      this.#isWorking = false;
      return null;
    }
  }
}

import { setTimeout as sleep } from "node:timers/promises";
import { CdnError, type ContentDeliveryNetwork, type OutdatedPages } from "@modulerjs/config";

/** Long enough for a CDN that limits the requests of a minute. */
const RETRY_MS = 15_000;
const MAX_ATTEMPTS = 5;

/** The products whose pages are out of date, by handle, or all the pages. */
type Changed = ReadonlySet<string> | "all";

/** Tells the CDN in front of the store which pages to forget, one request after the other. */
export class EdgeCache {
  #waiting: Changed | null = null;
  #running: Promise<void> | null = null;

  /**
   * @param cdn The CDN.
   * @param locales The languages of the store.
   * @param wait Waits before another attempt, in milliseconds.
   */
  constructor(
    private readonly cdn: ContentDeliveryNetwork,
    private readonly locales: readonly string[],
    private readonly wait: (ms: number) => Promise<unknown> = sleep,
  ) {}

  /**
   * Forget pages. Several calls are sent one after the other, and those that wait become one. A
   * failure is only logged: a page expires by itself after a few minutes.
   *
   * @param handles The products that changed; every page of the store by default.
   */
  async purge(handles?: readonly string[]): Promise<void> {
    this.#add(handles ? new Set(handles) : "all");
    this.#running ??= this.#run().finally(() => {
      this.#running = null;
    });
    await this.#running;
  }

  #add(changed: Changed): void {
    const waiting = this.#waiting ?? new Set<string>();
    this.#waiting =
      changed === "all" || waiting === "all" ? "all" : new Set([...waiting, ...changed]);
  }

  /** Send what waits until nothing does. */
  async #run(): Promise<void> {
    let attempts = 0;
    while (this.#waiting) {
      const changed = this.#waiting;
      this.#waiting = null;
      try {
        await this.cdn.purge(changed === "all" ? "all" : this.#pagesOf(changed));
        attempts = 0;
      } catch (error) {
        attempts += 1;
        const isKnown = error instanceof CdnError;
        if (!isKnown || !error.isTemporary || attempts === MAX_ATTEMPTS) {
          // The message of another error could hold a secret of the adapter.
          const reason = isKnown ? error.message : "unexpected error";
          console.error(`The CDN did not forget the pages (${reason})`);
          return;
        }
        this.#add(changed);
        await this.wait(RETRY_MS);
      }
    }
  }

  /** @param handles Some products. @returns The pages that show them, in every language. */
  #pagesOf(handles: ReadonlySet<string>): OutdatedPages {
    // By prefix, because an address with parameters is another entry of the cache.
    const shared = [...handles].flatMap((handle) => [`products/${handle}`, `bundles/${handle}`]);
    return {
      prefixes: this.locales.flatMap((locale) =>
        ["categories", ...shared].map((path) => `/${locale}/${path}`),
      ),
      // The prefix of a home page would be the one of the whole language.
      paths: this.locales.map((locale) => `/${locale}`),
    };
  }
}

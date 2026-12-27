import { setTimeout as sleep } from "node:timers/promises";
import { findModule, type OutdatedPages } from "@modulerjs/config";
import { type Backend, BackendError } from "./backend.js";
import type { LiveConfig } from "./live-config.js";

/** Long enough for a CDN that limits the requests of a minute. */
const RETRY_MS = 15_000;
const MAX_ATTEMPTS = 5;

/** The products whose pages are out of date, by handle, or all the pages. */
type Changed = ReadonlySet<string> | "all";

/**
 * Makes the CDN in front of the store forget pages, one request after the other. The backend calls
 * the CDN, because it has its keys.
 */
export class EdgeCache {
  #waiting: Changed | null = null;
  #running: Promise<void> | null = null;

  /**
   * @param backend The backend.
   * @param config The config of the store, which says whether it has a CDN.
   * @param wait Waits before another attempt, in milliseconds.
   */
  constructor(
    private readonly backend: Pick<Backend, "call">,
    private readonly config: Pick<LiveConfig, "read">,
    private readonly wait: (ms: number) => Promise<unknown> = sleep,
  ) {}

  /** @returns Whether a CDN keeps the pages of the store. */
  async isUsed(): Promise<boolean> {
    return findModule(await this.config.read(), "cdn") !== undefined;
  }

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
        const config = await this.config.read();
        if (!findModule(config, "cdn")) return;
        const pages = changed === "all" ? "all" : pagesOf(changed, config.locales);
        await this.backend.call("/store/moduler/cdn", {
          method: "POST",
          body: { pages },
          isOwn: true,
        });
        attempts = 0;
      } catch (error) {
        attempts += 1;
        const isTemporary = error instanceof BackendError && [429, 503].includes(error.status);
        if (!isTemporary || attempts === MAX_ATTEMPTS) {
          console.error(`The CDN did not forget the pages: ${(error as Error).message}`);
          return;
        }
        this.#add(changed);
        await this.wait(RETRY_MS);
      }
    }
  }
}

/**
 * List the pages that show some products.
 *
 * @param handles The products.
 * @param locales The languages of the store.
 * @returns The pages, in every language.
 */
function pagesOf(handles: ReadonlySet<string>, locales: readonly string[]): OutdatedPages {
  // By prefix, because an address with parameters is another entry of the cache.
  const shared = [...handles].flatMap((handle) => [`products/${handle}`, `bundles/${handle}`]);
  return {
    prefixes: locales.flatMap((locale) =>
      ["categories", ...shared].map((path) => `/${locale}/${path}`),
    ),
    // The prefix of a home page would be the one of the whole language.
    paths: locales.map((locale) => `/${locale}`),
  };
}

import { setTimeout as sleep } from "node:timers/promises";
import { findModule, type OutdatedPages } from "@moduler/config";
import { publicPath, type StoreLanguages } from "@moduler/languages/addresses";
import { type Backend, BackendError } from "./backend.js";
import type { CatalogChange } from "./cache-tags.js";
import type { LiveConfig } from "./live-config.js";

/** Long enough for a CDN that limits the requests of a minute. */
const RETRY_MS = 15_000;
const MAX_ATTEMPTS = 5;

/** What changed in the catalog, or all the pages. */
type Changed = readonly CatalogChange[] | "all";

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
   * @param change The products that changed; every page of the store by default.
   */
  async purge(change?: CatalogChange): Promise<void> {
    this.#add(change ? [change] : "all");
    this.#running ??= this.#run().finally(() => {
      this.#running = null;
    });
    await this.#running;
  }

  #add(changed: Changed): void {
    const waiting = this.#waiting ?? [];
    this.#waiting = changed === "all" || waiting === "all" ? "all" : [...waiting, ...changed];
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
        const pages = changed === "all" ? "all" : pagesOf(changed, config);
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
 * List the pages that show the products that changed: their own, those of their categories and the
 * home page.
 *
 * @param changes What changed.
 * @param store The languages of the store.
 * @returns The pages, in every language, at their old addresses too.
 */
function pagesOf(changes: readonly CatalogChange[], store: StoreLanguages): OutdatedPages {
  const sections = (["products", "categories"] as const).flatMap((kind) =>
    changes
      .flatMap((change) => change[kind])
      .flatMap(({ paths }) => paths)
      .filter(({ locale }) => store.locales.includes(locale))
      .flatMap(({ locale, path }) =>
        (kind === "products" ? ["products", "bundles"] : [kind]).map((section) =>
          publicPath(store, locale, `/${section}/${path}`),
        ),
      ),
  );
  return {
    // By prefix, because an address with parameters is another entry of the cache.
    prefixes: [...new Set(sections)],
    // The prefix of a home page would be the one of the whole language.
    paths: store.locales.map((locale) => publicPath(store, locale, "/")),
  };
}

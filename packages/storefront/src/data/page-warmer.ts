import { publicPath } from "@moduler/languages/addresses";
import type { Catalog } from "./catalog.js";
import type { LiveConfig } from "./live-config.js";

/** Few enough for the visitors not to notice, on a small server. */
const AT_ONCE = 4;
const PAGE_TIMEOUT_MS = 30_000;
/** A large store in many languages is not worth a longer wait: the best pages come first. */
const TOTAL_MS = 120_000;

/** How the preparation went. */
interface WarmUpReport {
  opened: number;
  failed: number;
  /** Pages left aside, because it took too long. */
  skipped: number;
}

/** Opens the most visited pages once, so that no visitor waits for them after a deployment. */
export class PageWarmer {
  /**
   * @param catalog Says which pages matter.
   * @param config The config of the store, for its languages.
   * @param origin Where the storefront reaches itself.
   * @param http The HTTP client.
   * @param now The current time, in milliseconds.
   */
  constructor(
    private readonly catalog: Pick<Catalog, "listCategories" | "listBestSellers">,
    private readonly config: Pick<LiveConfig, "read">,
    private readonly origin: string,
    private readonly http: typeof fetch = (input, init) => fetch(input, init),
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Open the home page, the categories and the best-selling products in every language, a few at
   * a time.
   *
   * @returns How many pages were opened.
   * @throws {BackendError} If the catalog cannot be read.
   */
  async run(): Promise<WarmUpReport> {
    const deadline = this.now() + TOTAL_MS;
    const waiting = await this.paths();
    const report: WarmUpReport = { opened: 0, failed: 0, skipped: 0 };
    const work = async () => {
      for (let path = waiting.shift(); path !== undefined; path = waiting.shift()) {
        if (this.now() >= deadline) report.skipped += 1;
        else if (await this.open(path)) report.opened += 1;
        else report.failed += 1;
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    return report;
  }

  /** @returns The pages, the most important first, whatever the language. */
  private async paths(): Promise<string[]> {
    const config = await this.config.read();
    const [categories, products] = await Promise.all([
      this.catalog.listCategories(config.defaultLocale),
      this.catalog.listBestSellers(),
    ]);
    const pages: ((locale: string) => string)[] = [
      () => "/",
      ...categories.map(
        ({ paths }) =>
          (locale: string) =>
            `/categories/${paths[locale]}`,
      ),
      ...products.map((paths) => (locale: string) => `/products/${paths[locale]}`),
    ];
    return pages.flatMap((pathIn) =>
      config.locales.map((locale) => publicPath(config, locale, pathIn(locale))),
    );
  }

  /** @param path A page. @returns Whether it opened. */
  private async open(path: string): Promise<boolean> {
    try {
      const response = await this.http(`${this.origin}${path}`, {
        cache: "no-store",
        redirect: "manual",
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
      });
      // The page is kept once it is complete.
      await response.arrayBuffer();
      return response.ok;
    } catch {
      return false;
    }
  }
}

import { setTimeout as sleep } from "node:timers/promises";
import type { CatalogChange, ChangedProducts } from "./changed-products";

const TIMEOUT_MS = 5_000;
/** An import changes many products at once: one refresh is enough for all of them. */
const GATHER_MS = 1_000;
/** Header that carries the secret shared with the storefront. */
export const REVALIDATE_HEADER = "x-moduler-revalidate";

interface Dependencies {
  /** The storefront, reached from the backend. */
  storefrontUrl: string;
  /** The secret shared with it; without one, pages expire by themselves. */
  secret: string | undefined;
  /** Where a storefront that does not answer is reported. */
  logger: { warn(message: string): void };
  /** Finds the products behind a change, or null when the whole catalog is concerned. */
  findProducts: (change: CatalogChange) => Promise<ChangedProducts | null>;
  http?: typeof fetch;
  /** How long a refresh waits for other changes. */
  gatherMs?: number;
}

/** Tells the storefront what changed, so that its cached pages are rebuilt. */
export class StorefrontCache {
  #next: Promise<void> | null = null;
  /** What the next refresh is about; null for the whole catalog. */
  #changed: { products: Set<string>; variants: Set<string> } | null = noChange();

  /** @param deps The storefront, and what finds the products of a change. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Expire the pages of the catalog. A failure is only logged: they expire on their own soon.
   *
   * @param change What changed; the whole catalog by default.
   */
  async expireCatalog(change?: CatalogChange): Promise<void> {
    const { secret, gatherMs = GATHER_MS } = this.deps;
    if (!secret) return;
    if (!change) this.#changed = null;
    change?.productIds?.forEach((id) => this.#changed?.products.add(id));
    change?.variantIds?.forEach((id) => this.#changed?.variants.add(id));
    this.#next ??= sleep(gatherMs).then(async () => {
      // A change that comes from now on may be too late for this refresh: it starts another.
      const changed = this.#changed;
      this.#next = null;
      this.#changed = noChange();
      const products = changed && (await this.find([...changed.products], [...changed.variants]));
      return this.refresh(secret, "catalog", products);
    });
    await this.#next;
  }

  /** Expire every page, because each one shows a setting. The next visitor sees the new values. */
  async expireSettings(): Promise<void> {
    if (this.deps.secret) await this.refresh(this.deps.secret, "settings");
  }

  /** Expire what shows the pages of the editor. The next visitor reads what was just saved. */
  async expirePages(): Promise<void> {
    if (this.deps.secret) await this.refresh(this.deps.secret, "pages");
  }

  /** @returns The products behind a change, or null for the whole catalog. */
  private async find(productIds: string[], variantIds: string[]): Promise<ChangedProducts | null> {
    try {
      return await this.deps.findProducts({ productIds, variantIds });
    } catch {
      this.deps.logger.warn("The changed products were not found: every page is refreshed");
      return null;
    }
  }

  /**
   * @param secret The secret shared with the storefront.
   * @param what What changed.
   * @param products The only products that changed, if they are known.
   */
  private async refresh(
    secret: string,
    what: "catalog" | "settings" | "pages",
    products?: ChangedProducts | null,
  ): Promise<void> {
    const { storefrontUrl, logger, http = fetch } = this.deps;
    try {
      const response = await http(`${storefrontUrl}/api/store/revalidate?what=${what}`, {
        method: "POST",
        headers: {
          [REVALIDATE_HEADER]: secret,
          ...(products && { "content-type": "application/json" }),
        },
        ...(products && { body: JSON.stringify(products) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) logger.warn(`The storefront refused to refresh (${response.status})`);
    } catch {
      logger.warn("The storefront did not answer the refresh");
    }
  }
}

/** @returns The start of a change. */
function noChange() {
  return { products: new Set<string>(), variants: new Set<string>() };
}

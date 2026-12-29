const TIMEOUT_MS = 5_000;
/** Header that carries the secret shared with the storefront. */
export const REVALIDATE_HEADER = "x-moduler-revalidate";

/** What the storefront must draw again. */
export type Outdated = "catalog" | "settings" | "pages";

interface Dependencies {
  /** The storefront, reached from the backend. */
  url: string;
  /** The secret shared with it; without one, pages expire by themselves. */
  secret: string | undefined;
  /** Where a storefront that does not answer is reported. */
  logger: { warn(message: string): void };
  http?: typeof fetch;
}

/** Tells the storefront what changed, so that its cached pages are drawn again. */
export class Storefront {
  /** @param deps Where the storefront is. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Expire pages. A failure is only logged: they expire on their own soon.
   *
   * @param what What changed.
   * @param about For the catalog, the only products that changed, if they are known.
   */
  async refresh(what: Outdated, about?: object | null): Promise<void> {
    const { url, secret, logger, http = fetch } = this.deps;
    if (!secret) return;
    try {
      const response = await http(`${url}/api/store/revalidate?what=${what}`, {
        method: "POST",
        headers: {
          [REVALIDATE_HEADER]: secret,
          ...(about && { "content-type": "application/json" }),
        },
        ...(about && { body: JSON.stringify(about) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) logger.warn(`The storefront refused to refresh (${response.status})`);
    } catch {
      logger.warn("The storefront did not answer the refresh");
    }
  }
}

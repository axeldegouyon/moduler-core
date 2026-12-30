import { CdnError, type ContentDeliveryNetwork, type OutdatedPages } from "@moduler/contracts";

/** The CDNs in front of the store: each one forgets the pages that changed. */
export class Edges implements ContentDeliveryNetwork {
  /** @param networks Those that are turned on. */
  constructor(private readonly networks: readonly ContentDeliveryNetwork[]) {}

  /** @inheritdoc */
  async purge(pages: OutdatedPages | "all"): Promise<void> {
    const results = await Promise.allSettled(this.networks.map((one) => one.purge(pages)));
    const errors = results.flatMap((result) =>
      result.status === "rejected" ? [result.reason as Error] : [],
    );
    if (errors.length === 0) return;
    const other = errors.find((error) => !(error instanceof CdnError));
    if (other) throw other;
    // Asking them all again is harmless, so one that may work later is enough to try again.
    const isTemporary = errors.some((error) => (error as CdnError).isTemporary);
    throw new CdnError(errors.map(({ message }) => message).join("; "), isTemporary);
  }
}

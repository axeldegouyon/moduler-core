import {
  type CdnContext,
  CdnError,
  type ContentDeliveryNetwork,
  type OutdatedPages,
  settingsOf,
} from "@modulerjs/config";
import { SandboxLog } from "@modulerjs/config/sandbox";
import { cdnSandbox } from "./index.js";

/** Writes each purge in `cdn.jsonl`. */
export class SandboxCdn implements ContentDeliveryNetwork {
  readonly purges: (OutdatedPages | "all")[] = [];
  /** Makes the next purges fail, to see the store try again. */
  failure: CdnError | null = null;
  readonly #log: SandboxLog;

  /** @param context The store config. */
  constructor({ config }: Pick<CdnContext, "config">) {
    this.#log = new SandboxLog(settingsOf(config, cdnSandbox).folder, "cdn");
  }

  /** @inheritdoc */
  async purge(pages: OutdatedPages | "all"): Promise<void> {
    if (this.failure) throw this.failure;
    await this.#log.write({ purge: pages });
    this.purges.push(pages);
  }
}

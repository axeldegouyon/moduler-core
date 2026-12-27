import type { StorefrontConfig } from "@modulerjs/config";
import type { Backend } from "./backend.js";
import { SETTINGS_TAG } from "./cache-tags.js";

/**
 * What the operators decide about the store: its regions, its languages, its modules and its
 * settings. The backend holds them, and tells the storefront when one of them changes.
 */
export class LiveConfig {
  /** @param backend The backend. */
  constructor(private readonly backend: Pick<Backend, "call">) {}

  /**
   * Read the config.
   *
   * @returns The config of now.
   * @throws {BackendError} If the backend has never answered.
   */
  readonly read = (): Promise<StorefrontConfig> =>
    this.backend.call<StorefrontConfig>("/store/moduler/config", { cacheTags: [SETTINGS_TAG] });
}

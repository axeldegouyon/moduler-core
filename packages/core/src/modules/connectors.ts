import type {
  InstalledModule,
  ModuleAccount,
  ModuleAdapters,
  ModuleDefinition,
  ModuleFamily,
  StoreConfig,
} from "@moduler/contracts";
import type { StoreState } from "../settings/index.js";
import type { ModuleRegistry } from "./registry.js";

/**
 * The service modules of the store, for a feature that keeps their accounts itself: a store can
 * have several accounts at the same service.
 */
export class Connectors {
  /**
   * @param registry The modules of the store.
   * @param store The state of the store.
   */
  constructor(
    private readonly registry: ModuleRegistry,
    private readonly store: { state: StoreState; config: StoreConfig },
  ) {}

  /** @param family A family. @returns Its modules, and whether each one is turned on. */
  list(family: ModuleFamily): { definition: ModuleDefinition; isActive: boolean }[] {
    const { registry, store } = this;
    return registry.list(family).map(({ definition }) => ({
      definition,
      isActive: registry.row(store.state, family, definition.name).is_active,
    }));
  }

  /** @param family Its family. @param name Its name. @returns What the module is, or undefined. */
  find<Family extends ModuleFamily>(
    family: Family,
    name: string,
  ): InstalledModule<Family>["definition"] | undefined {
    return this.registry.find(family, name)?.definition;
  }

  /**
   * Build the server part of a module for an account.
   *
   * @param family Its family.
   * @param name Its name.
   * @param account The settings and the keys of the account.
   * @returns The adapter; null when the account is not complete.
   */
  build<Family extends ModuleFamily>(
    family: Family,
    name: string,
    account: ModuleAccount,
  ): ModuleAdapters[Family] | null {
    return this.registry.build(family, name, this.store, account);
  }

  /** @returns The networks where the store may buy advertising, with their names for people. */
  adChannels(): { name: string; title: string }[] {
    return this.registry.adChannels();
  }

  /** @param sealed What the database keeps of the keys. @returns The keys, by name. */
  open(sealed: string | null): Record<string, string> {
    return this.registry.open(sealed);
  }

  /**
   * Change the keys of an account.
   *
   * @param definition The module.
   * @param sealed What the database keeps; null when there is none.
   * @param changes The new keys, by name; an empty one takes the key away.
   * @returns What to keep.
   * @throws {StoreError} If the module has no such key.
   */
  changeSecrets(
    definition: ModuleDefinition,
    sealed: string | null,
    changes: Readonly<Record<string, string>>,
  ): string | null {
    return this.registry.changeSecrets(definition, sealed, changes);
  }
}

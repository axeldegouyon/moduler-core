import type { ModuleDefinition, PaymentAdapter, StoreConfig } from "@moduler/contracts";
import { findModule } from "@moduler/contracts";
import type { ModuleRegistry } from "../modules/index.js";
import { notAllowed } from "../platform/errors.js";
import type { StoreState } from "../settings/index.js";

/** A payment module that has its keys. */
export interface PaymentModule {
  definition: ModuleDefinition;
  adapter: PaymentAdapter;
  /** Whether customers can still choose it. */
  isOn: boolean;
}

/**
 * The payment modules of the store. One that was turned off still answers: its payments can be
 * refunded or contested, and its cards removed.
 */
export class PaymentAdapters {
  readonly #built = new Map<string, PaymentAdapter | null>();

  /** @param registry The modules. @param store What the operators decided. */
  constructor(
    private readonly registry: Pick<ModuleRegistry, "list" | "build">,
    private readonly store: { state: StoreState; config: StoreConfig },
  ) {}

  /** @param name A payment. @returns What talks to its provider; null without its keys. */
  find(name: string): PaymentAdapter | null {
    if (!this.#built.has(name)) {
      this.#built.set(name, this.registry.build("payment", name, this.store));
    }
    return this.#built.get(name)!;
  }

  /** @param name A payment. @returns What talks to its provider. @throws {StoreError} Without its keys. */
  get(name: string): PaymentAdapter {
    const adapter = this.find(name);
    if (!adapter) throw notAllowed(`The payment ${name} is not set up`);
    return adapter;
  }

  /** @param name A payment. @returns Whether customers can choose it. */
  isOn(name: string): boolean {
    return findModule(this.store.config, "payment", name) !== undefined;
  }

  /** @returns Every payment that has its keys. */
  list(): PaymentModule[] {
    return this.registry.list("payment").flatMap(({ definition }) => {
      const adapter = this.find(definition.name);
      return adapter ? [{ definition, adapter, isOn: this.isOn(definition.name) }] : [];
    });
  }
}

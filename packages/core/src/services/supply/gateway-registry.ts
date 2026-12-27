import { MedusaError } from "@medusajs/framework/utils";
import {
  checkAccount,
  describeFields,
  type InstalledModule,
  type SchemaField,
  type StoreConfig,
  SupplierError,
  type SupplierGateway,
} from "@modulerjs/config";
import type { StoreState } from "../../modules/settings/service";
import type { SupplierRecord } from "../../modules/supply/service";
import type { ModuleRegistry } from "../modules/module-registry";

type Account = Pick<SupplierRecord, "id" | "adapter_key" | "settings" | "secrets">;

/** A way to reach suppliers, as the admin shows it. */
export interface ConnectorView {
  key: string;
  title: string;
  /** What the operator types in about the account. */
  fields: SchemaField[];
  /** The keys of the account. Their values never leave the server. */
  secrets: { name: string; isRequired: boolean }[];
}

/** The connector that every store has: an operator tells the supplier about each order. */
export const MANUAL = "manual";
/** The store itself, when no external supplier prepares its orders. */
export const OWN = "own";

/** @param supplier A supplier. @returns Whether the operators write its shipping prices. */
export function hasOwnRates({ adapter_key }: Pick<SupplierRecord, "adapter_key">): boolean {
  return adapter_key === MANUAL || adapter_key === OWN;
}

/**
 * The supplier modules, and the adapter of each supplier. It is kept while the settings of the
 * store change, because an adapter can hold a session with its supplier.
 */
export class SupplierGatewayRegistry {
  readonly #gateways = new Map<string, { account: string; gateway: SupplierGateway }>();
  #store: { state: StoreState; config: StoreConfig } | null = null;

  /** @param modules The modules of the store. */
  constructor(private readonly modules: ModuleRegistry) {}

  /** @param store The state of the store, from now on. */
  use(store: { state: StoreState; config: StoreConfig }): void {
    this.#store = store;
  }

  /** @returns The connectors a new supplier can have: those of the modules that are turned on. */
  list(): ConnectorView[] {
    const { state } = this.#current();
    return this.modules
      .list("supplier")
      .filter(
        ({ definition: { name } }) =>
          name === MANUAL || this.modules.row(state, "supplier", name).is_active,
      )
      .map(({ definition }) => ({
        key: definition.name,
        title: definition.title,
        // The shipping prices of the store have a page of their own.
        fields: definition.name === MANUAL ? [] : describeFields(definition.settings),
        secrets: [
          ...(definition.secrets ?? []).map((name) => ({ name, isRequired: true })),
          ...(definition.optionalSecrets ?? []).map((name) => ({ name, isRequired: false })),
        ],
      }));
  }

  /**
   * Check what an operator says about an account.
   *
   * @param key The connector.
   * @param settings The settings of the account.
   * @returns The settings, with the defaults of the connector.
   * @throws {MedusaError} If the connector is not installed or refuses a setting.
   */
  check(key: string, settings: Record<string, unknown>): Record<string, unknown> {
    const { definition } = this.#find(key);
    const result = checkAccount({ ...definition, secrets: [] }, { settings, secrets: {} });
    if (result.problems.length === 0) return result.settings;
    throw new MedusaError(MedusaError.Types.INVALID_DATA, result.problems.join("; "));
  }

  /**
   * Change the keys of an account.
   *
   * @param key The connector.
   * @param sealed What the database keeps; null when there is none.
   * @param changes The new keys, by name; an empty one takes the key away.
   * @returns What to keep.
   * @throws {MedusaError} If the connector has no such key.
   */
  changeSecrets(
    key: string,
    sealed: string | null,
    changes: Readonly<Record<string, string>>,
  ): string | null {
    const { definition } = this.#find(key);
    return this.modules.changeSecrets(definition, sealed, changes);
  }

  /** @param supplier A supplier. @returns The names of its keys that are known. */
  knownSecrets({ secrets }: Pick<Account, "secrets">): string[] {
    return Object.keys(this.modules.open(secrets));
  }

  /** @param supplier A supplier. @returns The keys it needs and does not have. */
  missingSecrets({ adapter_key, secrets }: Omit<Account, "id" | "settings">): string[] {
    const known = this.modules.open(secrets);
    const needed = this.modules.find("supplier", adapter_key)?.definition.secrets ?? [];
    return needed.filter((name) => !known[name]?.trim());
  }

  /**
   * Get the adapter of a supplier, built once for each version of its account.
   *
   * @param supplier The supplier.
   * @returns The adapter.
   * @throws {SupplierError} If its module is not installed, or its account is not complete. Orders
   *   then wait for an operator, like with a supplier that does not answer.
   */
  of(supplier: Account): SupplierGateway {
    const { id, adapter_key: key, settings, secrets } = supplier;
    const store = this.#current();
    const account = JSON.stringify([key, settings, secrets, store.config.regions]);
    const known = this.#gateways.get(id);
    if (known?.account === account) return known.gateway;
    if (!this.modules.find("supplier", key)) {
      throw new SupplierError(`The module of the supplier, "${key}", is not installed`);
    }
    const missing = this.missingSecrets(supplier);
    if (missing.length > 0) {
      throw new SupplierError(`The supplier has no key: ${missing.join(", ")}`);
    }
    const own = { settings: settings ?? {}, secrets: this.modules.open(secrets) };
    const gateway = this.modules.build("supplier", key, store, own);
    if (!gateway) throw new SupplierError("The account of the supplier is not complete");
    this.#gateways.set(id, { account, gateway });
    return gateway;
  }

  /** @returns The state of the store. */
  #current(): { state: StoreState; config: StoreConfig } {
    if (!this.#store) throw new Error("The suppliers are used before the store is read");
    return this.#store;
  }

  /** @param key A name that may come from a request. @returns The module. @throws If none has it. */
  #find(key: string): InstalledModule<"supplier"> {
    const module = this.modules.find("supplier", key);
    if (module) return module;
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      `No supplier module "${key}" is installed`,
    );
  }
}

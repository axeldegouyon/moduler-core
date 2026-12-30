import { type FeatureContext, invalid } from "@moduler/sdk/feature";
import {
  checkAccount,
  type InstalledModule,
  SupplierError,
  type SupplierGateway,
} from "@moduler/sdk/service";
import { describeFields, type SchemaField, type StoreConfig } from "@moduler/sdk";
import { ownRatesSchema, toRateTable } from "../shipping/own-rates.ts";
import { ManualSupplierAdapter } from "./manual-supplier.ts";
import type { SupplierRecord } from "./records.ts";

type Account = Pick<SupplierRecord, "id" | "adapter_key" | "settings" | "secrets">;
type Definition = InstalledModule<"supplier">["definition"];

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

interface Dependencies extends Pick<FeatureContext<unknown, object>, "connectors" | "memory"> {
  config: Pick<StoreConfig, "regions">;
}

/**
 * What talks to each supplier. The adapter of a supplier is kept while the settings of the store
 * change, because it can hold a session.
 */
export class SupplierGateways {
  private readonly deps: Dependencies;

  /** @param deps The supplier modules, what is kept between two settings, and the regions. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /** @returns The connectors a new supplier can have: a person, and the modules that are on. */
  list(): ConnectorView[] {
    const modules = this.deps.connectors.list("supplier").filter(({ isActive }) => isActive);
    return [
      { key: MANUAL, title: "By hand", fields: [], secrets: [] },
      ...modules.map(({ definition }) => ({
        ...{ key: definition.name, title: definition.title },
        fields: describeFields(definition.settings),
        secrets: [
          ...(definition.secrets ?? []).map((name) => ({ name, isRequired: true })),
          ...(definition.optionalSecrets ?? []).map((name) => ({ name, isRequired: false })),
        ],
      })),
    ];
  }

  /**
   * Check what an operator says about an account.
   *
   * @param key The connector.
   * @param settings The settings of the account.
   * @returns The settings, with the defaults of the connector.
   * @throws {StoreError} If the connector is not installed or refuses a setting.
   */
  check(key: string, settings: Record<string, unknown>): Record<string, unknown> {
    if (key === MANUAL) return ownRatesSchema.parse({});
    const result = checkAccount({ ...this.#find(key), secrets: [] }, { settings, secrets: {} });
    if (result.problems.length === 0) return result.settings;
    throw invalid(result.problems.join("; "));
  }

  /**
   * Change the keys of an account.
   *
   * @param key The connector.
   * @param sealed What the database keeps; null when there is none.
   * @param changes The new keys, by name; an empty one takes the key away.
   * @returns What to keep.
   * @throws {StoreError} If the connector has no such key.
   */
  changeSecrets(
    key: string,
    sealed: string | null,
    changes: Readonly<Record<string, string>>,
  ): string | null {
    if (Object.keys(changes).length === 0) return sealed;
    return this.deps.connectors.changeSecrets(this.#find(key), sealed, changes);
  }

  /** @param supplier A supplier. @returns The names of its keys that are known. */
  knownSecrets({ secrets }: Pick<Account, "secrets">): string[] {
    return Object.keys(this.deps.connectors.open(secrets));
  }

  /** @param supplier A supplier. @returns The keys it needs and does not have. */
  missingSecrets({ adapter_key, secrets }: Pick<Account, "adapter_key" | "secrets">): string[] {
    const known = this.deps.connectors.open(secrets);
    const needed = this.deps.connectors.find("supplier", adapter_key)?.secrets ?? [];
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
    const { connectors, memory, config } = this.deps;
    const { id, adapter_key: key, settings, secrets } = supplier;
    if (hasOwnRates(supplier)) {
      return new ManualSupplierAdapter(toRateTable(ownRatesSchema.parse(settings), config.regions));
    }
    const account = JSON.stringify([key, settings, secrets, config.regions]);
    const known = memory.get(`gateway:${id}`) as
      { account: string; gateway: SupplierGateway } | undefined;
    if (known?.account === account) return known.gateway;
    if (!connectors.find("supplier", key)) {
      throw new SupplierError(`The module of the supplier, "${key}", is not installed`);
    }
    const missing = this.missingSecrets(supplier);
    if (missing.length > 0) {
      throw new SupplierError(`The supplier has no key: ${missing.join(", ")}`);
    }
    const own = { settings: settings ?? {}, secrets: connectors.open(secrets) };
    const gateway = connectors.build("supplier", key, own);
    if (!gateway) throw new SupplierError("The account of the supplier is not complete");
    memory.set(`gateway:${id}`, { account, gateway });
    return gateway;
  }

  /** @param key A name that may come from a request. @returns The module. @throws If none has it. */
  #find(key: string): Definition {
    const definition = this.deps.connectors.find("supplier", key);
    if (definition) return definition;
    throw invalid(`No supplier module "${key}" is installed`);
  }
}

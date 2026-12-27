import { MedusaError } from "@medusajs/framework/utils";
import type { StoreConfig } from "@modulerjs/config";
import {
  type OwnRates,
  ownRatesProblems,
  ownRatesSchema,
} from "../../modules/supply/domain/own-rates";
import type SupplyModuleService from "../../modules/supply/service";
import type { SupplierRecord } from "../../modules/supply/service";
import type { CatalogSync } from "./catalog-sync";
import {
  type ConnectorView,
  hasOwnRates,
  OWN,
  type SupplierGatewayRegistry,
} from "./gateway-registry";
import type { OwnDelivery } from "./own-delivery";
import type { SupplierSync } from "./supplier-sync";
import type { Suppliers } from "./suppliers";

/** What an operator says about a supplier. */
export interface SupplierInput {
  name: string;
  ship_from_country: string;
  settings: Record<string, unknown>;
  /** The keys to change, by name; an empty one takes the key away. */
  secrets: Record<string, string>;
}

/** A supplier, as the admin shows it: the names of its keys, never their values. */
export type SupplierView = Omit<SupplierRecord, "secrets"> & {
  known_secrets: string[];
  missing_secrets: string[];
};

interface Dependencies {
  supply: SupplyModuleService;
  gateways: Pick<
    SupplierGatewayRegistry,
    "list" | "check" | "changeSecrets" | "knownSecrets" | "missingSecrets"
  >;
  suppliers: Pick<Suppliers, "active" | "own" | "lastExternal" | "find">;
  own: Pick<OwnDelivery, "copyCosts">;
  sync: Pick<SupplierSync, "syncRates" | "syncCatalog">;
  catalog: Pick<CatalogSync, "restoreStock" | "checkMargins">;
  /** Creates the shipping options of the active supplier's methods. */
  offerShipping: () => Promise<void>;
  regions: StoreConfig["regions"];
}

/** The shipping prices that the operators write, for the store or for a supplier without an API. */
export interface OwnRatesView extends OwnRates {
  supplier_id: string;
  supplier: string;
}

/** Longest list of variants quoted in a message. */
const MAX_NAMED = 10;

/** What operators do with the suppliers of the store. */
export class SupplierDesk {
  /** @param deps The services it coordinates. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Describe the external suppliers, and the connectors a new one can use.
   *
   * @returns The active supplier first, then the others by name; and whether one of them gets the
   *   next orders, or the store ships them itself.
   */
  async list(): Promise<{
    is_external: boolean;
    suppliers: SupplierView[];
    connectors: ConnectorView[];
  }> {
    const { supply, gateways } = this.deps;
    const suppliers = await supply.listSuppliers({}, { order: { name: "ASC" } });
    const isOwn = ({ adapter_key }: SupplierRecord) => adapter_key === OWN;
    return {
      is_external: !suppliers.some((supplier) => supplier.is_active && isOwn(supplier)),
      suppliers: suppliers
        .filter((supplier) => !isOwn(supplier))
        .map((supplier) => this.view(supplier))
        .sort((a, b) => Number(b.is_active) - Number(a.is_active)),
      connectors: gateways.list(),
    };
  }

  /**
   * Add a supplier. It receives no order until it is activated.
   *
   * @param input What the operator typed in, and the connector.
   * @returns The supplier.
   * @throws {MedusaError} If the connector is not installed or refuses a setting.
   */
  async create(input: SupplierInput & { adapter_key: string }): Promise<SupplierView> {
    const { supply, gateways } = this.deps;
    const { adapter_key: key } = input;
    const supplier = await supply.createSuppliers({
      ...input,
      settings: gateways.check(key, input.settings),
      secrets: gateways.changeSecrets(key, null, input.secrets),
    });
    return this.view(supplier);
  }

  /**
   * Change a supplier. Its connector stays: the orders it has could not be followed with
   * another one.
   *
   * @param id The supplier.
   * @param input What the operator typed in.
   * @returns The supplier.
   * @throws {MedusaError} If it does not exist, or its connector refuses a setting.
   */
  async update(id: string, input: SupplierInput): Promise<SupplierView> {
    const { supply, gateways } = this.deps;
    const { adapter_key: key, secrets, settings } = await supply.retrieveSupplier(id);
    const supplier = await supply.updateSuppliers({
      id,
      ...input,
      // The shipping prices of the store are changed on their own page.
      settings: hasOwnRates({ adapter_key: key }) ? settings : gateways.check(key, input.settings),
      secrets: gateways.changeSecrets(key, secrets, input.secrets),
    });
    return this.view(supplier);
  }

  /**
   * Send the next orders to a supplier. Nothing changes until it can deliver everything the
   * current one does; the orders already sent stay where they are.
   *
   * @param id The supplier.
   * @throws {MedusaError} If one of its keys or a product is missing.
   * @throws {SupplierError} If its shipping rates or its catalog cannot be read.
   */
  async activate(id: string): Promise<void> {
    const supplier = await this.deps.supply.retrieveSupplier(id);
    if (supplier.is_active) return;
    this.assertHasKeys(supplier);
    await this.assertHasProducts(id);
    await this.giveOrders(supplier);
  }

  /**
   * Choose who gets the next orders: an external supplier, or the store itself. The orders that
   * somebody already has stay where they are.
   *
   * @param isExternal Whether it is the external supplier, which is the one that had them last.
   * @throws {MedusaError} If one of its keys is missing.
   * @throws {SupplierError} If its shipping rates or its catalog cannot be read.
   */
  async setExternal(isExternal: boolean): Promise<void> {
    const { own, suppliers } = this.deps;
    const [current, next] = await Promise.all([
      suppliers.active(),
      isExternal ? suppliers.lastExternal() : suppliers.own(),
    ]);
    if (current.id === next.id) return;
    this.assertHasKeys(next);
    if (!isExternal) await own.copyCosts(current.id);
    await this.giveOrders(next);
  }

  /**
   * Read the shipping prices that the operators write.
   *
   * @param id The supplier; the active one by default.
   * @returns The prices, or null when the supplier gives its own.
   */
  async rates(id?: string): Promise<OwnRatesView | null> {
    const supplier = await this.deps.suppliers.find(id);
    if (!hasOwnRates(supplier)) return null;
    return {
      ...ownRatesSchema.parse(supplier.settings),
      supplier_id: supplier.id,
      supplier: supplier.name,
    };
  }

  /**
   * Change the shipping prices that the operators write. The checkout uses them at once.
   *
   * @param id The supplier.
   * @param rates The prices.
   * @throws {MedusaError} If the supplier gives its own prices, or these contradict each other.
   */
  async saveRates(id: string, rates: OwnRates): Promise<void> {
    const { supply, sync, offerShipping, regions } = this.deps;
    const supplier = await supply.retrieveSupplier(id);
    const problems = hasOwnRates(supplier)
      ? ownRatesProblems(rates, regions)
      : ["This supplier gives its own shipping prices"];
    if (problems.length > 0) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, problems.join("; "));
    }
    await supply.updateSuppliers({ id, settings: { ...rates } });
    if (!supplier.is_active) return;
    await sync.syncRates(id);
    await offerShipping();
  }

  /**
   * Send the next orders to a supplier, once its rates and its stock are known.
   *
   * @param supplier The supplier.
   */
  private async giveOrders({ id, adapter_key }: SupplierRecord): Promise<void> {
    const { supply, sync, catalog, offerShipping } = this.deps;
    await sync.syncRates(id);
    await sync.syncCatalog(id);
    await supply.activateSupplier(id);
    await offerShipping();
    // A store that ships itself counts its stock in the admin.
    if (adapter_key === OWN) return;
    await catalog.restoreStock();
    await catalog.checkMargins();
  }

  /** @param supplier A supplier. @throws {MedusaError} If it needs a key that nobody gave. */
  private assertHasKeys(supplier: SupplierRecord): void {
    const missing = this.deps.gateways.missingSecrets(supplier);
    if (missing.length === 0) return;
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Add the keys of this supplier first: ${missing.join(", ")}`,
    );
  }

  /** @param supplier A supplier. @returns What the admin may see of it. */
  private view({ secrets, ...supplier }: SupplierRecord): SupplierView {
    const { gateways } = this.deps;
    return {
      ...supplier,
      known_secrets: gateways.knownSecrets({ secrets }),
      missing_secrets: gateways.missingSecrets({ ...supplier, secrets }),
    };
  }

  /**
   * Refuse a supplier that lacks a product the current one delivers: its orders would be paid,
   * then stay without a supplier.
   *
   * @param id The supplier.
   * @throws {MedusaError} If a product is missing; the message names it at the current supplier.
   */
  private async assertHasProducts(id: string): Promise<void> {
    const { supply } = this.deps;
    const [current, next] = await Promise.all([
      supply.listSupplierProducts({ supplier: { is_active: true } } as never, {
        take: null as never,
      }),
      supply.listSupplierProducts({ supplier_id: id }, { take: null as never }),
    ]);
    const known = new Set(next.map(({ variant_id }) => variant_id));
    const missing = current.filter(({ variant_id }) => !known.has(variant_id));
    if (missing.length === 0) return;
    const names = missing.slice(0, MAX_NAMED).map(({ supplier_sku }) => supplier_sku);
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      `Map these products to this supplier first (SKU at the current one): ${names.join(", ")}${
        missing.length > MAX_NAMED ? `, and ${missing.length - MAX_NAMED} more` : ""
      }`,
    );
  }
}

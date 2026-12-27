import type { MedusaContainer } from "@medusajs/framework/types";
import type { ModuleAccount, ModuleFamily, SettingValues } from "@modulerjs/config";
import type { FirstState } from "../../modules/settings/service";
import { SETTINGS_MODULE } from "../../modules/settings";
import type SettingsModuleService from "../../modules/settings/service";
import { getRuntime } from "../../runtime";
import { addSamplePages } from "../pages/sample-pages";
import { StoreSetup } from "./store-setup";

export interface StoreTargets {
  /** The key that identifies the storefront; it is public by design. */
  publishableKey: string;
  salesChannelId: string;
  locationId: string;
  shippingProfileId: string;
  supplierId: string;
}

/** A module that a store starts with, turned on. */
export type FirstModule = { family: ModuleFamily; name: string } & Partial<ModuleAccount>;

/** What the operator said when they opened the store. */
export interface StoreAnswers extends Pick<FirstState, "setup"> {
  settings?: SettingValues;
  /** The modules to turn on; only orders without payment by default. */
  modules?: readonly FirstModule[];
}

/**
 * Prepare the store: write the settings and the drafts of the pages that the database does not
 * have yet, run the scripts of its themes and modules, choose its first supplier, then give Medusa what the operators decided: regions, taxes, languages,
 * shipping options and the storefront's key.
 * It runs at every deployment, changes nothing when nothing changed, and never
 * touches a product.
 *
 * @param container Medusa's container.
 * @param answers What the operator said when they opened the store. What is already in the
 *   database is left as it is.
 * @returns What a catalog is attached to.
 * @throws {SettingsError} If a setting is not accepted.
 * @throws {SetupError} If a region or a language is not accepted.
 * @throws If the supplier's rates cannot be read and none were read before.
 */
export async function setupStore(
  container: MedusaContainer,
  answers: StoreAnswers = {},
): Promise<StoreTargets> {
  const settings = container.resolve<SettingsModuleService>(SETTINGS_MODULE);
  const { modules: desk, packageScripts } = await getRuntime(container);
  const modules = answers.modules?.map((module) => desk.firstRow(module));
  await settings.open({ setup: answers.setup, modules });
  await packageScripts.install();
  const { base } = await getRuntime(container);
  const { refused } = await settings.fill(base, answers.settings);
  const runtime = await getRuntime(container);
  const { config, suppliers, supplierSync, supply, logger, pages, pageStore } = runtime;
  if (refused.length > 0) {
    logger.warn(
      `These settings are no longer accepted, so their default is used: ${refused.join(", ")}`,
    );
  }
  const drafts = await addSamplePages({ store: pageStore, pages, config });
  if (drafts.length > 0) {
    logger.info(`Pages to complete and to publish in the admin: ${drafts.join(", ")}`);
  }
  const supplier = await suppliers.ensureActive();
  try {
    await supplierSync.syncRates();
  } catch (error) {
    // A supplier that is down must not stop a deployment: the last rates still serve checkout.
    const known = await supply.listSupplierShippingMethods({ supplier_id: supplier.id });
    if (known.length === 0) throw error;
    logger.warn("The supplier's rates could not be read; the previous ones are kept");
  }
  const setup = new StoreSetup(container, config, supplier.ship_from_country);
  return {
    ...(await setup.run()),
    supplierId: supplier.id,
    shippingProfileId: await setup.ensureShippingProfile(),
  };
}

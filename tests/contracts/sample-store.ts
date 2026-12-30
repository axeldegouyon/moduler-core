import type { z } from "zod";
import {
  type ActiveModule,
  checkAccount,
  type InstalledModule,
  type ModuleContext,
  type ModuleDefinition,
  describeActive,
} from "@moduler/contracts";
import {
  changeSettings,
  defaultSettings,
  type SettingValues,
  withSettings,
} from "@moduler/contracts";
import type { StoreConfig } from "@moduler/contracts";
import { baseConfig, newSetup, type StoreSetupInput } from "@moduler/contracts";

/** What a test changes in the sample store. */
export interface SampleStore {
  setup?: Partial<StoreSetupInput>;
  domain?: string;
  settings?: SettingValues;
  /** The modules that are turned on, with their settings. */
  modules?: readonly { module: InstalledModule; settings?: Record<string, unknown> }[];
}

/**
 * Build the config of a store, for a test.
 *
 * @param options What the test changes.
 * @returns The config of a new store, with the changes.
 * @throws If a setting or a module is not accepted.
 */
export function sampleConfig(options: SampleStore = {}): StoreConfig {
  const { setup: changes, domain = "localhost:3000", settings = {}, modules = [] } = options;
  const setup = newSetup("sample-store", changes);
  const countries = setup.regions.flatMap((region) => region.countries);
  const active: ActiveModule[] = modules.map(({ module, settings: own = {} }) =>
    describeActive(module, module.definition.settings.parse(own), { countries }),
  );
  const base = baseConfig(setup, domain, active);
  return withSettings(base, changeSettings(base, defaultSettings(), settings));
}

/**
 * Build what the server part of a module receives, for its tests.
 *
 * @param definition The module.
 * @param account What an operator would type in.
 * @param config The store; a new one by default.
 * @returns The context.
 * @throws {Error} If the module does not accept the account.
 */
export function sampleContext<Settings extends z.ZodObject, Secret extends string>(
  definition: ModuleDefinition<ModuleDefinition["family"], string, Settings, Secret>,
  account: { settings?: z.input<Settings>; secrets?: Partial<Record<Secret, string>> } = {},
  config: StoreConfig = sampleConfig(),
): ModuleContext<Settings, Secret> {
  const secrets = (account.secrets ?? {}) as Partial<Record<Secret, string>>;
  const { settings, problems } = checkAccount(definition as unknown as ModuleDefinition, {
    settings: account.settings ?? {},
    secrets: secrets as Record<string, string>,
  });
  if (problems.length > 0) throw new Error(problems.join("; "));
  return {
    config,
    settings: settings as z.output<Settings>,
    secrets,
    signingSecret: "sample-signing-secret",
    contacts: { resolve: async () => null },
  };
}

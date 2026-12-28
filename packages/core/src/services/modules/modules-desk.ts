import { MedusaError } from "@medusajs/framework/utils";
import {
  checkAccount,
  describeFields,
  type InstalledModule,
  MODULE_FAMILIES,
  type ModuleDefinition,
  type ModuleFamily,
  moduleFolder,
  MODULES_FOLDER,
  NO_MODULE,
  type SchemaField,
  type SetupReport,
  SINGLE_FAMILIES,
} from "@moduler/config";
import type SettingsModuleService from "../../modules/settings/service";
import type { ModuleRow, StoreState } from "../../modules/settings/service";
import type SupplyModuleService from "../../modules/supply/service";
import type { FirstModule } from "../store/setup";
import type { StorefrontCache } from "../store/storefront-cache";
import { hasOwnRates } from "../supply/gateway-registry";
import type { ModuleRegistry } from "./module-registry";

/** A module, as the admin shows it. */
interface ModuleView {
  family: ModuleFamily;
  name: string;
  /** Its folder, such as `local/modules/email-smtp`; null for the choice of none. */
  folder: string | null;
  title: string;
  isSandbox: boolean;
  is_active: boolean;
  /** What the operator types in about the account. */
  fields: SchemaField[];
  values: Record<string, unknown>;
  /** The keys of the account. Their values never leave the server. */
  secrets: { name: string; isRequired: boolean; is_set: boolean }[];
  /** What prevents a module that is turned on from working. */
  problems: string[];
  /** The addresses that the service must call, to type in there. */
  webhooks: { use: "payments" | "payouts" | "supplier"; url: string }[];
  /** Whether it can prepare its service, for example create the campaigns. */
  canPrepare: boolean;
}

/** What an operator says about a module. */
interface ModuleInput {
  is_active: boolean;
  settings: Record<string, unknown>;
  /** The keys to change, by name; an empty one takes the key away. */
  secrets: Record<string, string>;
}

interface Dependencies {
  registry: ModuleRegistry;
  store: Pick<SettingsModuleService, "latest" | "saveModule" | "turnOff">;
  supply: Pick<SupplyModuleService, "listSuppliers">;
  storefrontCache: Pick<StorefrontCache, "expireSettings">;
  /** Where the services reach the backend. */
  adminUrl: string;
  logger: { info(message: string): void };
  /** Gives Medusa the payments of each region. */
  applySetup: () => Promise<void>;
}

/** What the admin shows of the choice of no module. */
const NO_ACCOUNT = { fields: [], values: {}, secrets: [], problems: [], webhooks: [] };

/** @param family A family. @returns Whether it uses one module at a time. */
const isSingle = (family: ModuleFamily) =>
  (SINGLE_FAMILIES as readonly ModuleFamily[]).includes(family);

/** Shows the modules of the store, turns them on and off, and keeps their accounts. */
export class ModulesDesk {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * @returns Every module, by family, after the choice of none. The supplier that every store has
   *   is not one to turn on.
   */
  async list(): Promise<ModuleView[]> {
    const { registry, store } = this.deps;
    const state = await store.latest();
    return MODULE_FAMILIES.flatMap((family) => {
      const modules = registry
        .list(family)
        .filter(
          ({ definition }) =>
            !(family === "supplier" && hasOwnRates({ adapter_key: definition.name })),
        )
        .map((module) => this.view(state, module));
      // A store always has a payment: "Orders without payment" is its choice of none.
      if (family === "payment") return modules;
      const none = {
        ...{ family, name: NO_MODULE, folder: null, title: "", isSandbox: false },
        canPrepare: false,
        ...NO_ACCOUNT,
        is_active: modules.every((module) => !module.is_active),
      };
      return [none, ...modules];
    });
  }

  /**
   * Turn a module on or off with the account that it has.
   *
   * @param folder Its folder, such as `local/modules/email-smtp`, or `local/modules/email-none` to
   *   use no module of a family.
   * @param isOn Whether the store uses it.
   * @param operatorId Who changes it; null for a command of the server.
   * @returns What changed, for the log.
   * @throws {MedusaError} If the module is not installed, or cannot be turned on or off like this.
   */
  async turn(folder: string, isOn: boolean, operatorId: string | null): Promise<string[]> {
    const { registry, store } = this.deps;
    const none = MODULE_FAMILIES.map((family) => ({ family, name: NO_MODULE }));
    const known = [...none, ...registry.list().map(({ definition }) => definition)];
    const found = known.find((one) => `${MODULES_FOLDER}/${moduleFolder(one)}` === folder);
    if (!found) throw new MedusaError(MedusaError.Types.NOT_FOUND, `The store has no ${folder}`);
    const { family, name } = found;
    const { settings } = registry.row(await store.latest(), family, name);
    return this.save(family, name, { is_active: isOn, settings, secrets: {} }, operatorId);
  }

  /**
   * Turn a module on or off, and change its account.
   *
   * @param family Its family.
   * @param name Its name.
   * @param input What the operator typed in.
   * @param operatorId Who changes it; null for a command of the server.
   * @returns What changed, for the log. The keys are named, never shown.
   * @throws {MedusaError} If the module is not installed, or cannot be turned on or off like this.
   */
  async save(
    family: ModuleFamily,
    name: string,
    input: ModuleInput,
    operatorId: string | null,
  ): Promise<string[]> {
    if (name === NO_MODULE) return this.useNone(family, input.is_active, operatorId);
    const { registry, store, storefrontCache, logger, applySetup } = this.deps;
    const module = this.find(family, name);
    const { definition } = module;
    const state = await store.latest();
    const before = registry.row(state, family, name);
    const secrets = registry.changeSecrets(definition, before.secrets, input.secrets);
    const { settings, problems } = checkAccount(definition, {
      settings: input.settings,
      secrets: registry.open(secrets),
    });
    // The account of a supplier is with the supplier: there can be several.
    if (family !== "supplier" && input.is_active && problems.length > 0) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, problems.join("; "));
    }
    if (before.is_active && !input.is_active) await this.assertCanStop(state, module);
    const turnOff = input.is_active && isSingle(family) ? this.others(module) : [];
    const row = { family, name, is_active: input.is_active, settings, secrets };
    await store.saveModule(row, turnOff, operatorId);
    const changes = describe(before, row, Object.keys(input.secrets));
    logger.info(
      `Module ${family}:${name} changed by ${operatorId ?? "a command"}: ${changes.join(", ")}`,
    );
    if (family === "payment") await applySetup();
    await storefrontCache.expireSettings();
    return changes.map((change) => `${family}:${name}: ${change}`);
  }

  /**
   * Prepare the service of a module, for example create its campaigns. It can run again after an
   * update: what exists is not replaced.
   *
   * @param family Its family.
   * @param name Its name.
   * @returns What was created, and what is left to do in the service.
   * @throws {MedusaError} If the module has nothing to prepare, or its account is not complete.
   */
  async prepare(family: ModuleFamily, name: string): Promise<SetupReport> {
    const { registry, store } = this.deps;
    this.find(family, name);
    const state = await store.latest();
    const { config } = registry.config(state);
    const adapter = family === "marketing" ? registry.build(family, name, { state, config }) : null;
    if (adapter?.setup) return adapter.setup();
    const message = "This module has nothing to prepare, or its account is not complete";
    throw new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
  }

  /**
   * Prepare a module that a new store starts with.
   *
   * @param module The module and its account.
   * @returns What to keep.
   * @throws {MedusaError} If the module is not installed, or refuses its account.
   */
  firstRow({ family, name, settings = {}, secrets = {} }: FirstModule): ModuleRow {
    const { definition } = this.find(family, name);
    const checked = checkAccount(definition, { settings, secrets });
    if (checked.problems.length > 0) {
      const message = `${family}:${name}: ${checked.problems.join("; ")}`;
      throw new MedusaError(MedusaError.Types.INVALID_DATA, message);
    }
    const sealed = this.deps.registry.changeSecrets(definition, null, secrets);
    return { family, name, is_active: true, settings: checked.settings, secrets: sealed };
  }

  /** @param state The state of the store. @param module A module. @returns What the admin shows. */
  private view(state: StoreState, module: InstalledModule): ModuleView {
    const { registry, adminUrl } = this.deps;
    const { definition } = module;
    const { family, name, title, isSandbox = false } = definition;
    const row = registry.row(state, family, name);
    const { settings, problems } = registry.check(state, module);
    const known = problems.length > 0 ? registry.tryOpen(row.secrets) : registry.open(row.secrets);
    const secret = (isRequired: boolean) => (key: string) => ({
      name: key,
      isRequired,
      is_set: Boolean(known[key]),
    });
    const isSupplier = family === "supplier";
    return {
      family,
      name,
      folder: `${MODULES_FOLDER}/${moduleFolder(definition)}`,
      title,
      isSandbox,
      is_active: row.is_active,
      fields: isSupplier ? [] : describeFields(definition.settings),
      values: isSupplier ? {} : settings,
      secrets: isSupplier
        ? []
        : [
            ...(definition.secrets ?? []).map(secret(true)),
            ...(definition.optionalSecrets ?? []).map(secret(false)),
          ],
      problems: row.is_active && !isSupplier ? problems : [],
      webhooks: webhooksOf(definition).map(({ use, path }) => ({
        use,
        url: new URL(path, adminUrl).href,
      })),
      canPrepare: family === "marketing" && row.is_active && !isSandbox,
    };
  }

  /** @param family A family. @param name A name. @returns The module. @throws {MedusaError} If none has it. */
  private find(family: ModuleFamily, name: string): InstalledModule {
    const module = this.deps.registry.find(family, name);
    if (module) return module;
    throw new MedusaError(MedusaError.Types.NOT_FOUND, `The store has no module ${family}:${name}`);
  }

  /**
   * Turn off every module of a family.
   *
   * @param family The family.
   * @param isOn Whether none is wanted. It cannot be turned off: a module takes its place.
   * @param operatorId Who changes it; null for a command of the server.
   * @returns What changed, for the log.
   * @throws {MedusaError} If the store cannot do without one of them.
   */
  private async useNone(
    family: ModuleFamily,
    isOn: boolean,
    operatorId: string | null,
  ): Promise<string[]> {
    const { registry, store, storefrontCache, logger } = this.deps;
    const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
    if (!isOn) throw refuse("Turn on a module of this family instead");
    if (family === "payment") throw refuse("Turn on the orders without payment instead");
    const state = await store.latest();
    const active = registry
      .list(family)
      .filter(({ definition }) => registry.row(state, family, definition.name).is_active);
    for (const module of active) await this.assertCanStop(state, module);
    const names = active.map(({ definition }) => definition.name);
    if (names.length === 0) return [];
    await store.turnOff(family, names, operatorId);
    logger.info(
      `Modules turned off by ${operatorId ?? "a command"}: ${family}: ${names.join(", ")}`,
    );
    await storefrontCache.expireSettings();
    return names.map((name) => `${family}:${name}: turned off`);
  }

  /** @param module A module. @returns The names of the others of its family. */
  private others({ definition: { family, name } }: InstalledModule): string[] {
    const names = this.deps.registry.list(family).map(({ definition }) => definition.name);
    return names.filter((other) => other !== name);
  }

  /**
   * Refuse to turn off a module that the store cannot do without.
   *
   * @param state The state of the store.
   * @param module The module.
   * @throws {MedusaError} If it is the last payment, or a supplier uses it.
   */
  private async assertCanStop(state: StoreState, module: InstalledModule): Promise<void> {
    const { family, name, title } = module.definition;
    const refuse = (message: string) => new MedusaError(MedusaError.Types.NOT_ALLOWED, message);
    if (family === "payment") {
      const others = this.others(module);
      const isLast = !state.modules.some(
        (row) => row.family === family && row.is_active && others.includes(row.name),
      );
      if (isLast) throw refuse("Turn on another payment first: customers could not pay any more");
    }
    if (family === "supplier") {
      const [supplier] = await this.deps.supply.listSuppliers({ adapter_key: name });
      if (supplier) throw refuse(`${title} cannot be turned off: ${supplier.name} uses it`);
    }
  }
}

/** @param definition A module. @returns The addresses that its service calls. */
function webhooksOf({ family, name, isSandbox, payoutAccount }: ModuleDefinition) {
  if (isSandbox) return [];
  if (family === "supplier") {
    return [{ use: "supplier" as const, path: "/hooks/moduler/supplier" }];
  }
  if (family !== "payment") return [];
  return [
    { use: "payments" as const, path: `/hooks/payment/${name}_${name}` },
    ...(payoutAccount ? [{ use: "payouts" as const, path: `/hooks/moduler/payouts/${name}` }] : []),
  ];
}

/**
 * Write what changed. The settings of an account can be personal, so only their names are kept.
 *
 * @param before The module before.
 * @param after The module after.
 * @param keys The keys that were typed in.
 * @returns One line per change.
 */
function describe(
  before: Pick<ModuleInput, "is_active" | "settings">,
  after: Pick<ModuleInput, "is_active" | "settings">,
  keys: readonly string[],
): string[] {
  const changes: string[] = [];
  if (before.is_active !== after.is_active) {
    changes.push(after.is_active ? "turned on" : "turned off");
  }
  const same = (key: string) =>
    JSON.stringify(before.settings[key]) === JSON.stringify(after.settings[key]);
  const settings = new Set([...Object.keys(before.settings), ...Object.keys(after.settings)]);
  changes.push(...[...settings].filter((key) => !same(key)).map((key) => `${key} changed`));
  changes.push(...keys.map((key) => `key ${key} changed`));
  return changes;
}

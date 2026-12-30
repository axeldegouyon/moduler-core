import {
  type ActiveModule,
  baseConfig,
  type BaseConfig,
  checkAccount,
  type ContactResolver,
  describeActive,
  defineModule,
  EVENT_PROPERTIES,
  type EventSchemas,
  type InstalledModule,
  type ModuleAccount,
  type ModuleAdapters,
  type ModuleDefinition,
  type ModuleFamily,
  isFeature,
  moduleFolder,
  MODULES_FOLDER,
  missingNeeds,
  type StoreConfig,
  withSettings,
  z,
} from "@moduler/contracts";
import { MAILERS } from "../emails/index.js";
import { FreeOrders } from "../payments/index.js";
import { decrypt, encrypt } from "../platform/crypto.js";
import type { ModuleRow, StoreState } from "../settings/index.js";
import { invalid } from "../platform/errors.js";

/** The name of the payment that places the orders and asks for nothing. */
export const WITHOUT_PAYMENT = "system";

/** What every store has, without any folder in `local/modules/`. */
const BUILT_IN: readonly InstalledModule[] = [
  {
    // An order is placed at once, and nobody pays.
    definition: defineModule({
      family: "payment",
      name: WITHOUT_PAYMENT,
      title: "Orders without payment",
      settings: z.strictObject({}),
    }),
    create: () => new FreeOrders(),
  },
  ...MAILERS,
];

/** The events of the core that run the orders. The rest tells how people behave. */
const CORE_OPERATIONS = Object.keys(EVENT_PROPERTIES).filter(
  (name) => name.startsWith("order.") && name !== "order.cross_sell_due",
);

/** What a module is before an operator says anything about it. */
const NOTHING = { is_active: false, settings: {}, secrets: null };
const NO_CONTACT: ContactResolver = { resolve: async () => null };

/** The modules that a store has, and what its operators said about each one. */
export class ModuleRegistry {
  readonly #modules: readonly InstalledModule[];

  /**
   * @param modules The modules of the store.
   * @param domain The host name customers type.
   * @param keys What encrypts the keys of the accounts, and signs what the modules give to people.
   */
  constructor(
    modules: readonly InstalledModule[],
    private readonly domain: string,
    private readonly keys: { encryption: string; signing: string },
  ) {
    this.#modules = [...BUILT_IN, ...modules];
  }

  /** @param family A family; all of them by default. @returns Its modules. */
  list(family?: ModuleFamily): readonly InstalledModule[] {
    return family
      ? this.#modules.filter(({ definition }) => definition.family === family)
      : this.#modules;
  }

  /** @param family Its family. @param name Its name. @returns The module, or undefined. */
  find<Family extends ModuleFamily>(
    family: Family,
    name: string,
  ): InstalledModule<Family> | undefined {
    return this.#modules.find(
      ({ definition }) => definition.family === family && definition.name === name,
    ) as InstalledModule<Family> | undefined;
  }

  /**
   * Find what the operators said about a module.
   *
   * @param state The state of the store.
   * @param family Its family.
   * @param name Its name.
   * @returns The row; an empty one when nobody said anything.
   */
  row(state: StoreState, family: ModuleFamily, name: string): ModuleRow {
    const known = state.modules.find((one) => one.family === family && one.name === name);
    return known ?? { family, name, ...NOTHING };
  }

  /** @returns The networks where the store may buy advertising, with their names for people. */
  adChannels(): { name: string; title: string }[] {
    return this.#modules.flatMap(({ definition: { adChannel, title } }) =>
      adChannel ? [{ name: adChannel, title }] : [],
    );
  }

  /** @param config The store. @returns The modules that work now. */
  active({ modules }: Pick<StoreConfig, "modules">): ModuleDefinition[] {
    return modules.map(({ family, name }) => this.find(family, name)!.definition);
  }

  /** @param state The state of the store. @returns The folders of the modules that are turned on. */
  activeFolders(state: StoreState): string[] {
    return this.#modules
      .filter(({ definition: { family, name } }) => this.row(state, family, name).is_active)
      .map(({ definition }) => `${MODULES_FOLDER}/${moduleFolder(definition)}`);
  }

  /** @param secrets The keys of an account. @returns What the database keeps, or null. */
  seal(secrets: Readonly<Record<string, string>>): string | null {
    return Object.keys(secrets).length > 0
      ? encrypt(JSON.stringify(secrets), this.keys.encryption)
      : null;
  }

  /**
   * Read the keys of an account.
   *
   * @param sealed What the database keeps.
   * @returns The keys, by name.
   * @throws {Error} If they were encrypted with another key than that of this server.
   */
  open(sealed: string | null): Record<string, string> {
    if (!sealed) return {};
    try {
      return JSON.parse(decrypt(sealed, this.keys.encryption)) as Record<string, string>;
    } catch {
      throw new Error("The keys of a module cannot be read: MODULER_ENCRYPTION_KEY has changed");
    }
  }

  /** @param sealed What the database keeps. @returns The keys; none when they cannot be read. */
  tryOpen(sealed: string | null): Record<string, string> {
    try {
      return this.open(sealed);
    } catch {
      return {};
    }
  }

  /**
   * Change the keys of an account. Those that the store makes by itself come with them.
   *
   * @param definition The module.
   * @param sealed What the database keeps.
   * @param changes The new keys, by name; an empty one takes the key away.
   * @returns What to keep.
   * @throws {StoreError} If the module has no such key.
   */
  changeSecrets(
    { secrets = [], optionalSecrets = [], makeSecrets = {} }: ModuleDefinition,
    sealed: string | null,
    changes: Readonly<Record<string, string>>,
  ): string | null {
    const known = new Set([...secrets, ...optionalSecrets]);
    const unknown = Object.keys(changes).filter((name) => !known.has(name));
    if (unknown.length > 0) {
      const message = `The module has no key named ${unknown.join(", ")}`;
      throw invalid(message);
    }
    const kept = Object.entries({ ...this.tryOpen(sealed), ...changes });
    const all = Object.fromEntries(kept.filter(([, value]) => value.trim()));
    const missing = Object.entries(makeSecrets).filter(([name]) => !all[name]);
    if (Object.keys(changes).length === 0 && missing.length === 0) return sealed;
    for (const [name, make] of missing) all[name] = make!();
    return this.seal(all);
  }

  /**
   * Put together everything about the store.
   *
   * @param state What the operators decided.
   * @returns The config, with the modules that are turned on. A service whose account a new
   *   version no longer accepts is left out, and so is a feature that lacks what it needs: the
   *   store must open.
   */
  config(state: StoreState): { base: BaseConfig; config: StoreConfig } {
    const countries = state.setup.regions.flatMap((region) => region.countries);
    const services: ActiveModule[] = [];
    const features: InstalledModule[] = [];
    for (const module of this.#modules) {
      const { family, name } = module.definition;
      if (!this.row(state, family, name).is_active) continue;
      if (isFeature(module.definition)) features.push(module);
      else {
        const { settings, problems } = this.check(state, module);
        if (problems.length === 0) services.push(describeActive(module, settings, { countries }));
      }
    }
    const active = [
      ...services,
      ...features
        .filter(({ definition }) => missingNeeds(definition, { modules: services }).length === 0)
        .map((module) => describeActive(module, this.settingsOf(state, module), { countries })),
    ];
    const base = baseConfig(state.setup, this.domain, active);
    return { base, config: withSettings(base, state.settings) };
  }

  /**
   * Read the settings of a feature. One that this version no longer accepts gets its default, so
   * that an update never stops a feature.
   *
   * @param state The state of the store.
   * @param module The feature.
   * @returns Every setting.
   */
  settingsOf(
    state: StoreState,
    { definition: { family, name, settings: schema } }: InstalledModule,
  ): Record<string, unknown> {
    let kept: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(this.row(state, family, name).settings)) {
      if (schema.safeParse({ ...kept, [key]: value }).success) kept = { ...kept, [key]: value };
    }
    return schema.parse(kept);
  }

  /** @returns The events that the store knows: those of the core, and of its modules. */
  events(): { schemas: EventSchemas; operations: ReadonlySet<string> } {
    const own = this.#modules.flatMap(({ definition }) => Object.entries(definition.events ?? {}));
    return {
      schemas: {
        ...EVENT_PROPERTIES,
        ...Object.fromEntries(own.map(([name, { properties }]) => [name, properties])),
      },
      operations: new Set([
        ...CORE_OPERATIONS,
        ...own.flatMap(([name, { isOperation }]) => (isOperation ? [name] : [])),
      ]),
    };
  }

  /**
   * Check what the operators said about a module.
   *
   * @param state The state of the store.
   * @param module The module.
   * @returns Its settings with their defaults, and what prevents it from working.
   */
  check(
    state: StoreState,
    { definition }: InstalledModule,
  ): { settings: Record<string, unknown>; problems: string[] } {
    const row = this.row(state, definition.family, definition.name);
    try {
      return checkAccount(definition, this.#accountOf(row));
    } catch (error) {
      return { settings: row.settings, problems: [(error as Error).message] };
    }
  }

  /**
   * Build the server part of a module, whether it is turned on or not: a payment that was made
   * with it can still be refunded.
   *
   * @param family Its family.
   * @param name Its name.
   * @param context The state of the store, and who the events are about.
   * @param own The account, when it is not that of the module, as for a supplier.
   * @returns The adapter; null when it has no server part, or its account is not complete.
   */
  build<Family extends ModuleFamily>(
    family: Family,
    name: string,
    context: { state: StoreState; config: StoreConfig; contacts?: ContactResolver },
    own?: ModuleAccount,
  ): ModuleAdapters[Family] | null {
    const module = this.find(family, name);
    if (!module?.create) return null;
    const { state, config, contacts = NO_CONTACT } = context;
    const account = own ?? this.#accountOf(this.row(state, family, name));
    const { settings, problems } = checkAccount(module.definition, account);
    if (problems.length > 0) return null;
    const { secrets } = account;
    return module.create({
      config,
      settings,
      secrets,
      signingSecret: this.keys.signing,
      contacts,
    }) as ModuleAdapters[Family];
  }

  /**
   * Build the modules of a family that are turned on.
   *
   * @param family The family.
   * @param context The state of the store.
   * @returns The adapters, by the name of their module.
   */
  buildAll<Family extends ModuleFamily>(
    family: Family,
    context: { state: StoreState; config: StoreConfig; contacts?: ContactResolver },
  ): Record<string, ModuleAdapters[Family]> {
    return Object.fromEntries(
      context.config.modules.flatMap((module) => {
        const adapter = module.family === family && this.build(family, module.name, context);
        return adapter ? [[module.name, adapter]] : [];
      }),
    );
  }

  /** @param row A row. @returns The account it holds. */
  #accountOf({ settings, secrets }: ModuleRow): ModuleAccount {
    return { settings, secrets: this.open(secrets) };
  }
}

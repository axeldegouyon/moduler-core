import {
  checkAccount,
  describeFields,
  type DnsRecord,
  type InstalledModule,
  MODULE_FAMILIES,
  type ModuleDefinition,
  type ModuleFamily,
  missingNeeds,
  isFeature,
  moduleFolder,
  type ModuleNeed,
  MODULES_FOLDER,
  NO_MODULE,
  type SchemaField,
  type SetupReport,
  type StoreAround,
  SINGLE_FAMILIES,
} from "@moduler/contracts";
import type { Hooks } from "../kernel/index.js";
import type { Db } from "../platform/database.js";
import type { FirstModule } from "../settings/index.js";
import type { ModuleRow, SettingsStore, StoreState } from "../settings/index.js";
import { type ModuleRegistry, WITHOUT_PAYMENT } from "./registry.js";
import { invalid, notAllowed, notFound } from "../platform/errors.js";

/** Something that the admin asks for a module. */
export interface ModuleField extends SchemaField {
  /** The names of its options, when they come from the other modules. */
  titles?: Record<string, string>;
}

/** A module, as the admin shows it. */
interface ModuleView {
  family: ModuleFamily;
  name: string;
  /** Its folder, such as `local/modules/payment-stripe`; null for the choice of none. */
  folder: string | null;
  title: string;
  isSandbox: boolean;
  /** Whether turning it on turns off the others of its family. */
  isSingle: boolean;
  is_active: boolean;
  /** What the operator types in about the account. */
  fields: ModuleField[];
  values: Record<string, unknown>;
  /** The keys of the account. Their values never leave the server. */
  secrets: { name: string; isRequired: boolean; is_set: boolean }[];
  /** What prevents a module that is turned on from working. */
  problems: string[];
  /** What the store lacks for it to be turned on. */
  needs: ModuleNeed[];
  /** The addresses that the service must call, to type in there. */
  webhooks: { use: "payments" | "payouts"; url: string }[];
  /** What to add to the DNS of the store for it to work. */
  records: DnsRecord[];
  /** Whether it can prepare its service, for example create the campaigns. */
  canPrepare: boolean;
  /** The charges that the features planned with it, which fail without it. */
  planned_charges: number;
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
  store: Pick<SettingsStore, "saveModule" | "turnOff">;
  db: Db;
  hooks: Pick<Hooks, "call">;
  state: StoreState;
  /** Draws again every page: each one shows what the modules bring. */
  refreshShop: () => Promise<void>;
  /** Where the services reach the backend. */
  adminUrl: string;
  logger: { info(message: string): void };
}

/** What the admin shows of the choice of no module. */
const NO_ACCOUNT = {
  ...{ fields: [], values: {}, secrets: [], problems: [], needs: [], webhooks: [], records: [] },
};

/** What a feature can lack, for the operator who turns it on. */
const NEEDS: Readonly<Record<ModuleNeed, string>> = {
  cards: "a payment that keeps cards",
};

/** @param family A family. @returns Whether it uses one module at a time. */
const isSingle = (family: ModuleFamily) =>
  (SINGLE_FAMILIES as readonly ModuleFamily[]).includes(family);

/** Shows the modules of the store, turns them on and off, and keeps their accounts. */
export class ModulesDesk {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * @returns Every module, by family, after the choice of none.
   */
  async list(): Promise<ModuleView[]> {
    const { registry, state } = this.deps;
    const planned = await this.plannedCharges();
    return MODULE_FAMILIES.flatMap((family) => {
      const modules = registry.list(family).map((module) => ({
        ...this.view(state, module),
        planned_charges: (family === "payment" && planned.get(module.definition.name)) || 0,
      }));
      // Each one is turned on and off by itself.
      if (family === "payment" || isFeature({ family })) return modules;
      const none = {
        ...{
          family,
          name: NO_MODULE,
          folder: null,
          title: "",
          isSandbox: false,
          isSingle: isSingle(family),
        },
        ...{ canPrepare: false, planned_charges: 0 },
        ...NO_ACCOUNT,
        is_active: modules.every((module) => !module.is_active),
      };
      return [none, ...modules];
    });
  }

  /**
   * Turn a module on or off with the account that it has.
   *
   * @param folder Its folder, such as `local/modules/payment-stripe`, or `local/modules/email-none` to
   *   use no module of a family.
   * @param isOn Whether the store uses it.
   * @param operatorId Who changes it; null for a command of the server.
   * @returns What changed, for the log.
   * @throws {StoreError} If the module is not installed, or cannot be turned on or off like this.
   */
  async turn(folder: string, isOn: boolean, operatorId: string | null): Promise<string[]> {
    const { registry, state } = this.deps;
    const none = MODULE_FAMILIES.map((family) => ({ family, name: NO_MODULE }));
    const known = [...none, ...registry.list().map(({ definition }) => definition)];
    const found = known.find((one) => `${MODULES_FOLDER}/${moduleFolder(one)}` === folder);
    if (!found) throw notFound(`The store has no ${folder}`);
    const { family, name } = found;
    const { settings } = registry.row(state, family, name);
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
   * @throws {StoreError} If the module is not installed, or cannot be turned on or off like this.
   */
  async save(
    family: ModuleFamily,
    name: string,
    input: ModuleInput,
    operatorId: string | null,
  ): Promise<string[]> {
    if (name === NO_MODULE) return this.useNone(family, input.is_active, operatorId);
    const { registry, store, state, refreshShop, logger } = this.deps;
    const module = this.find(family, name);
    const { definition } = module;
    const before = registry.row(state, family, name);
    const secrets = registry.changeSecrets(definition, before.secrets, input.secrets);
    const { settings, problems } = checkAccount(definition, {
      settings: input.settings,
      secrets: registry.open(secrets),
    });
    const { base } = registry.config(state);
    if (problems.length === 0) {
      problems.push(...(definition.check?.(settings, base) ?? []));
      problems.push(...missingNeeds(definition, base).map((need) => `needs ${NEEDS[need]}`));
    }
    // The account of a supplier is with the supplier: there can be several.
    if (family !== "supplier" && input.is_active && problems.length > 0) {
      throw invalid(problems.join("; "));
    }
    if (before.is_active && !input.is_active) await this.assertCanStop(state, module);
    if (!before.is_active && input.is_active) await this.assertFreeAddresses(definition);
    const turnOff = input.is_active && isSingle(family) ? this.others(module) : [];
    const row = { family, name, is_active: input.is_active, settings, secrets };
    await store.saveModule(row, turnOff, operatorId);
    const changes = describe(before, row, Object.keys(input.secrets));
    logger.info(
      `Module ${family}:${name} changed by ${operatorId ?? "a command"}: ${changes.join(", ")}`,
    );
    await refreshShop();
    return changes.map((change) => `${family}:${name}: ${change}`);
  }

  /**
   * Prepare the service of a module, for example create its campaigns. It can run again after an
   * update: what exists is not replaced.
   *
   * @param family Its family.
   * @param name Its name.
   * @returns What was created, and what is left to do in the service.
   * @throws {StoreError} If the module has nothing to prepare, or its account is not complete.
   */
  async prepare(family: ModuleFamily, name: string): Promise<SetupReport> {
    const { registry, state } = this.deps;
    this.find(family, name);
    const { config } = registry.config(state);
    const adapter = family === "marketing" ? registry.build(family, name, { state, config }) : null;
    if (adapter?.setup) return adapter.setup();
    const message = "This module has nothing to prepare, or its account is not complete";
    throw notAllowed(message);
  }

  /**
   * Prepare a module that a new store starts with.
   *
   * @param module The module and its account.
   * @returns What to keep.
   * @throws {StoreError} If the module is not installed, or refuses its account.
   */
  firstRow({ family, name, settings = {}, secrets = {} }: FirstModule): ModuleRow {
    const { definition } = this.find(family, name);
    const checked = checkAccount(definition, { settings, secrets });
    if (checked.problems.length > 0) {
      const message = `${family}:${name}: ${checked.problems.join("; ")}`;
      throw invalid(message);
    }
    const sealed = this.deps.registry.changeSecrets(definition, null, secrets);
    return { family, name, is_active: true, settings: checked.settings, secrets: sealed };
  }

  /**
   * Turn on the first kind of product that the store has, when none is: it sells nothing without.
   */
  async ensureKind(): Promise<void> {
    const { state, logger } = this.deps;
    const kinds = this.#kinds();
    if (kinds.some((module) => this.#isOn(state, module))) return;
    const [first] = kinds;
    if (first) await this.turn(`${MODULES_FOLDER}/${moduleFolder(first.definition)}`, true, null);
    else logger.info("The store has no module for a kind of product: it cannot sell anything yet");
  }

  /** @returns The modules that bring a kind of product. */
  #kinds(): InstalledModule[] {
    const { registry } = this.deps;
    return [...registry.list("product")];
  }

  /** @param state The state of the store. @param module A module. @returns Whether it is on. */
  #isOn(state: StoreState, { definition: { family, name } }: InstalledModule): boolean {
    return this.deps.registry.row(state, family, name).is_active;
  }

  /** @returns How many charges the features planned with each payment, by its name. */
  private async plannedCharges(): Promise<Map<string, number>> {
    const { db, hooks } = this.deps;
    const planned = new Map<string, number>();
    for (const { answer } of await hooks.call("payments.planned", db, {})) {
      for (const [name, count] of answer) planned.set(name, (planned.get(name) ?? 0) + count);
    }
    return planned;
  }

  /** @param state The state of the store. @param module A module. @returns What the admin shows. */
  private view(state: StoreState, module: InstalledModule): Omit<ModuleView, "planned_charges"> {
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
    const { base } = registry.config(state);
    return {
      family,
      name,
      folder: `${MODULES_FOLDER}/${moduleFolder(definition)}`,
      title,
      isSandbox,
      isSingle: isSingle(family),
      is_active: row.is_active,
      fields: isSupplier ? [] : fieldsOf(definition, base),
      values: isSupplier ? {} : settings,
      secrets: isSupplier
        ? []
        : [
            ...(definition.secrets ?? []).map(secret(true)),
            ...(definition.optionalSecrets ?? []).map(secret(false)),
          ],
      problems: row.is_active && !isSupplier ? problems : [],
      needs: missingNeeds(definition, base),
      webhooks: webhooksOf(definition).map(({ use, path }) => ({
        use,
        url: new URL(path, adminUrl).href,
      })),
      records: problems.length > 0 ? [] : this.records(state, definition, settings, known),
      canPrepare: family === "marketing" && row.is_active && !isSandbox,
    };
  }

  /** @returns What a module needs in the DNS, with the address that the emails come from. */
  private records(
    { settings: { emails, identity } }: StoreState,
    { dnsRecords }: ModuleDefinition,
    settings: Record<string, unknown>,
    secrets: Readonly<Record<string, string>>,
  ): DnsRecord[] {
    const fromAddress = emails.fromAddress ?? identity.supportEmail;
    return dnsRecords?.({ settings, secrets, fromAddress }) ?? [];
  }

  /** @param family A family. @param name A name. @returns The module. @throws {StoreError} If none has it. */
  private find(family: ModuleFamily, name: string): InstalledModule {
    const module = this.deps.registry.find(family, name);
    if (module) return module;
    throw notFound(`The store has no module ${family}:${name}`);
  }

  /**
   * Turn off every module of a family.
   *
   * @param family The family.
   * @param isOn Whether none is wanted. It cannot be turned off: a module takes its place.
   * @param operatorId Who changes it; null for a command of the server.
   * @returns What changed, for the log.
   * @throws {StoreError} If the store cannot do without one of them.
   */
  private async useNone(
    family: ModuleFamily,
    isOn: boolean,
    operatorId: string | null,
  ): Promise<string[]> {
    const { registry, store, state, refreshShop, logger } = this.deps;
    const refuse = (message: string) => notAllowed(message);
    if (!isOn) throw refuse("Turn on a module of this family instead");
    if (isFeature({ family }) || family === "payment") throw refuse("Turn off each module instead");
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
    await refreshShop();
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
   * @throws {StoreError} If it is the last payment of a store that sells, or the last kind of
   *   product, or if a feature uses it.
   */
  private async assertCanStop(state: StoreState, module: InstalledModule): Promise<void> {
    const { hooks, db } = this.deps;
    const { family, name, title, productKind } = module.definition;
    const refuse = (message: string) => notAllowed(message);
    if (family === "payment" && !state.settings.checkout.disabled) {
      const others = this.others(module);
      const isLast = !state.modules.some(
        (row) => row.family === family && row.is_active && others.includes(row.name),
      );
      if (isLast) throw refuse("Turn on another payment first: customers could not pay any more");
    }
    if (productKind && !this.#kinds().some((one) => one !== module && this.#isOn(state, one))) {
      throw refuse("A store needs a kind of product: turn on another one first");
    }
    const [needed] = await hooks.call("module.stopping", db, { family, name });
    if (needed) throw refuse(`${title} cannot be turned off: ${needed.answer}`);
  }

  /**
   * The pages of a module come before those of the operator, which nobody could read any more.
   *
   * @param definition A module to turn on.
   * @throws {StoreError} If a page of the store has an address that the module needs.
   */
  private async assertFreeAddresses({ title, addresses = {} }: ModuleDefinition): Promise<void> {
    const words = Object.entries(addresses).flatMap(([word, own]) => [word, ...Object.values(own)]);
    if (words.length === 0) return;
    const page = await this.deps.db
      .selectFrom("page_text")
      .innerJoin("page", "page.id", "page_text.page_id")
      .select(["page_text.path", "page_text.title"])
      // The articles have a section of their own.
      .where("page.type", "!=", "ARTICLE")
      .where("page_text.path", "in", words)
      .executeTakeFirst();
    if (!page) return;
    throw notAllowed(
      `${title} needs the address "${page.path}": change the one of the page "${page.title}" first`,
    );
  }
}

/** @param definition A module. @returns The addresses that its service calls. */
function webhooksOf({ family, name, isSandbox, payoutAccount }: ModuleDefinition) {
  if (isSandbox || family !== "payment" || name === WITHOUT_PAYMENT) return [];
  return [
    { use: "payments" as const, path: `/hooks/payment/${name}` },
    ...(payoutAccount ? [{ use: "payouts" as const, path: `/hooks/payouts/${name}` }] : []),
  ];
}

/** @param definition A module. @param store What is around it. @returns What the admin asks for it. */
function fieldsOf({ settings, options }: ModuleDefinition, store: StoreAround): ModuleField[] {
  const known = options?.(store) ?? {};
  return describeFields(settings).map((field) => {
    const choices = known[field.key];
    if (!choices) return field;
    return {
      ...field,
      options: choices.map(({ value }) => value),
      titles: Object.fromEntries(choices.map(({ value, title }) => [value, title])),
    };
  });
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

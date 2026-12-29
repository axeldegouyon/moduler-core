import type { ModuleFamily, SchemaField } from "@moduler/config";
import type { AccountKey } from "../ui";

/** The choice of no module, which every family has but the payments. */
export const NONE = "none";
/** The families that use one module at a time. */
export const SINGLE: readonly ModuleFamily[] = ["email", "marketing", "cdn"];

/** A module of the store, as the server describes it. */
export interface StoreModule {
  family: ModuleFamily;
  name: string;
  /** Null for the choice of none. */
  folder: string | null;
  title: string;
  isSandbox: boolean;
  is_active: boolean;
  fields: SchemaField[];
  values: Record<string, unknown>;
  secrets: AccountKey[];
  problems: string[];
  webhooks: { use: "payments" | "payouts" | "supplier"; url: string }[];
  canPrepare: boolean;
  /** Those that a payment charges. */
  subscriptions: number;
}

/** A theme that the store has. */
export interface Theme {
  name: string;
  title: string;
  version: string | null;
  isUsed: boolean;
}

/** What an operator chose for a module: on or off, and its account. */
export interface ModuleChange {
  module: StoreModule;
  is_active: boolean;
  settings: Record<string, unknown>;
  /** Only the keys that change. */
  secrets: Record<string, string>;
}

/** A theme or a module to install, to update or to remove. */
export interface PackageChange {
  action: "install" | "update" | "remove";
  name: string;
  folder: string;
  withData?: boolean;
}

/** What waits for the button "Apply". */
export interface StoreChanges {
  modules: ModuleChange[];
  theme: Theme | null;
  packages: PackageChange[];
  archives: File[];
}

export const NO_CHANGES: StoreChanges = { modules: [], theme: null, packages: [], archives: [] };

/** @param one A module. @param other Another one. @returns Whether they are the same. */
const isSame = (one: StoreModule, other: StoreModule) =>
  one.family === other.family && one.name === other.name;

/** @returns Whether turning one module on turns the other one off. */
const excludes = (one: StoreModule, other: StoreModule) =>
  one.family === other.family &&
  !isSame(one, other) &&
  (SINGLE.includes(one.family) || one.name === NONE || other.name === NONE);

/** @returns What waits for a module. */
export const changeOf = (changes: StoreChanges, module: StoreModule): ModuleChange | undefined =>
  changes.modules.find((change) => isSame(change.module, module));

/**
 * Tell whether the store uses a module once the changes are applied.
 *
 * @param changes What waits.
 * @param module The module.
 * @param modules All the modules, which say whether the choice of none is the one left.
 * @returns True when it does.
 */
export function isOnAfter(
  changes: StoreChanges,
  module: StoreModule,
  modules: readonly StoreModule[],
): boolean {
  if (module.name === NONE) {
    const others = modules.filter((other) => excludes(module, other));
    return others.every((other) => !isOnAfter(changes, other, modules));
  }
  const change = changeOf(changes, module);
  if (change) return change.is_active;
  const isReplaced = changes.modules.some(
    (other) => other.is_active && excludes(other.module, module),
  );
  return module.is_active && !isReplaced;
}

/**
 * Add what an operator chose for a module, in place of what they chose before.
 *
 * @param changes What waits.
 * @param change The choice.
 * @returns What waits then.
 */
export function withModule(changes: StoreChanges, change: ModuleChange): StoreChanges {
  const secrets = { ...changeOf(changes, change.module)?.secrets, ...change.secrets };
  const others = changes.modules.filter(
    (other) =>
      !isSame(other.module, change.module) &&
      !(change.is_active && other.is_active && excludes(change.module, other.module)),
  );
  return { ...changes, modules: [...others, { ...change, secrets }] };
}

/** @returns What waits, without a module. */
export function withoutModule(changes: StoreChanges, module: StoreModule): StoreChanges {
  return { ...changes, modules: changes.modules.filter((one) => !isSame(one.module, module)) };
}

/** @returns What waits, with this change of a theme or a module in place of the one before. */
export function withPackage(changes: StoreChanges, change: PackageChange): StoreChanges {
  return { ...changes, packages: [...withoutPackage(changes, change.name).packages, change] };
}

/** @returns What waits, without the change of a theme or a module. */
export function withoutPackage(changes: StoreChanges, name: string): StoreChanges {
  return { ...changes, packages: changes.packages.filter((one) => one.name !== name) };
}

/**
 * List what the store works with once the changes are applied.
 *
 * @param changes What waits.
 * @param modules All the modules.
 * @param themes All the themes.
 * @returns Their folders, which cannot be removed.
 */
export function usedAfter(
  changes: StoreChanges,
  modules: readonly StoreModule[],
  themes: readonly Theme[],
): Set<string> {
  const theme = changes.theme ?? themes.find(({ isUsed }) => isUsed);
  const active = modules
    .filter(({ folder }) => folder)
    .filter((one) => isOnAfter(changes, one, modules));
  return new Set([
    ...active.map(({ folder }) => folder!),
    ...(theme ? [`local/themes/${theme.name}`] : []),
  ]);
}

/** @returns Whether the store must be built again. */
export const needsBuild = ({ packages, archives }: StoreChanges): boolean =>
  packages.length + archives.length > 0;

/** @returns Whether something waits. */
export const hasChanges = (changes: StoreChanges): boolean =>
  changes.modules.length > 0 || changes.theme !== null || needsBuild(changes);

/**
 * Order the changes of the modules: a store always needs a payment, so what is turned on comes
 * before what is turned off.
 *
 * @param changes What waits.
 * @returns The changes of the modules.
 */
export const inOrder = ({ modules }: StoreChanges): ModuleChange[] => [
  ...modules.filter(({ is_active }) => is_active),
  ...modules.filter(({ is_active }) => !is_active),
];

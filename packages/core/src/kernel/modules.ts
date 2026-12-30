import {
  type AdminAccess,
  type InstalledModule,
  isFeature,
  moduleFolder,
} from "@moduler/contracts";
import type { Db } from "../platform/database.js";
import { type AnyFeature, featureOf, type FeatureParts } from "./feature.js";
import type { HookOwner } from "./hooks.js";
import { OwnTables } from "./own-tables.js";
import type { CoreServices } from "./services.js";

/** A feature that the store has, once for the whole process. */
export interface InstalledFeature {
  /** Its name, such as `reviews`. */
  name: string;
  /** Its folder, which its addresses start with. */
  folder: string;
  module: InstalledModule;
  server: AnyFeature;
  tables: OwnTables;
  /** What it keeps while the settings change. */
  memory: Map<string, unknown>;
}

/** A feature with the settings of the moment. */
export interface BuiltFeature extends HookOwner {
  parts: FeatureParts;
}

/** @param module A module. @returns The schema of its tables, such as `module_payment_stripe`. */
export function schemaOf(module: InstalledModule["definition"]): string {
  return `module_${moduleFolder(module).replaceAll("-", "_")}`;
}

/** @param modules The modules of a store. @returns The features among them. */
export function installedFeatures(modules: readonly InstalledModule[]): InstalledFeature[] {
  return modules
    .filter(({ definition }) => isFeature(definition))
    .map((module) => {
      const { definition } = module;
      const server = featureOf(module);
      const tables = new OwnTables(schemaOf(definition), server.tables?.names ?? []);
      const folder = moduleFolder(definition);
      return { name: definition.name, folder, module, server, tables, memory: new Map() };
    });
}

/**
 * Build a feature.
 *
 * @param feature The feature.
 * @param core The services of the store.
 * @param own Whether the feature is on, and its settings.
 * @returns What it does now.
 */
export function buildFeature(
  { name, server, tables, memory }: InstalledFeature,
  core: CoreServices,
  { isActive, settings }: { isActive: boolean; settings: Record<string, unknown> },
): BuiltFeature {
  const scope = <Database extends Db>(db: Database) => tables.scope(db);
  const changes: CoreServices["changes"] = {
    run: (work, db) => core.changes.run((transaction) => work(scope(transaction)), db),
  };
  const alerts = core.alerts.of(server.alerts ?? { en: {} });
  const parts = server.build({ ...core, db: scope(core.db), changes, alerts, settings, memory });
  return { name, isActive, hooks: parts.hooks ?? {}, scope, parts };
}

/**
 * List who may use the admin of the features.
 *
 * @param features The features.
 * @returns The access of each part, by the beginning of its address: `reviews`, `product-physical/stock`.
 */
export function featureAccess(
  features: readonly InstalledFeature[],
): ReadonlyMap<string, AdminAccess> {
  return new Map(
    features.flatMap(({ folder, module: { definition } }) => [
      [folder, "management"] as const,
      ...Object.entries(definition.access ?? {}).map(
        ([part, access]) => [part ? `${folder}/${part}` : folder, access] as const,
      ),
    ]),
  );
}

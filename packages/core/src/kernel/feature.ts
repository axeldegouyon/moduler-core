import type {
  EmailSet,
  EventSink,
  FeatureFamily,
  InstalledModule,
  ModuleContext,
  ModuleDefinition,
  ModuleServer,
} from "@moduler/contracts";
import type { z } from "zod";
import type { Alerts, AlertTexts } from "../alerts/index.js";
import type { App, Request } from "../http.js";
import type { JobHandler, Task } from "../platform/queue.js";
import type { StoreHooks } from "./hook-types.js";
import type { ProductKind } from "./kinds.js";
import type { CoreServices } from "./services.js";
import type { OwnChanges, OwnDb } from "./own-tables.js";

/** Raises the alerts of a module, which its server part declares. */
export type OwnAlerts = Pick<Alerts<string>, "raise">;

/** What the core gives to a module: its services, and what the operator chose for this module. */
export interface FeatureContext<Settings, Own extends object> extends Omit<
  CoreServices,
  "db" | "changes" | "alerts"
> {
  /** The database, with the tables of the core and those of the module. */
  db: OwnDb<Own>;
  /** Runs the changes of the module, each in one transaction. */
  changes: OwnChanges<Own>;
  alerts: OwnAlerts;
  settings: Settings;
  /** What it keeps while the settings of the store change, such as a session with a service. */
  memory: Map<string, unknown>;
}

/** What a module does, with the settings of the moment. It costs nothing to build. */
export interface FeatureParts<Services extends object = object, Own extends object = object> {
  /** Its services, for its routes. */
  services: Services;
  /** What it does at the moments of the store. */
  hooks?: Partial<StoreHooks<Own>>;
  /** How its products are sold, for a module whose definition brings a kind of product. */
  products?: ProductKind<Own>;
  /** What it does after an answer, or again until it works. */
  jobs?: readonly JobHandler[];
  /** What comes back at a time of the day, while it is on. */
  tasks?: readonly Task[];
  /** Receives the events of the store after they happened, each one until it takes it. */
  sink?: EventSink;
  /** Gives the store what the module cannot work without, when it opens or its setup changes. */
  prepare?(): Promise<void>;
}

/**
 * Its routes, by who calls them. Each address starts with the folder of the module, such as
 * `/store/reviews`. They are added once, and answer 404 while the module is off. Each function
 * also receives what gives the services of the module, with the settings of the moment.
 */
export interface FeatureRoutes<Services extends object> {
  /** Under `/store`: the storefront. */
  shop?(app: App, own: (c: Request) => Services): void;
  /** Under `/admin`: the operators that the definition lets in. */
  admin?(app: App, own: (c: Request) => Services): void;
  /** Under `/hooks`: other services. Each request must prove where it comes from. */
  hooks?(app: App, own: (c: Request) => Services): void;
  /**
   * The requests that carry files: their full address, such as `/store/reviews`, and what each one
   * may weigh, in megabytes.
   */
  bodies?: Readonly<Record<string, number>>;
}

/** The tables of a module, by name. The type says what is in each one. */
export interface TableNames<Own extends object> {
  names: readonly (keyof Own & string)[];
}

/** The server part of a feature. */
export interface FeatureServer<Settings, Services extends object, Own extends object> {
  /** The tables that its install script creates. No other table of the store has their name. */
  tables?: TableNames<Own>;
  /** What it alerts the operators about, by language: `name.title` and `name.text`. */
  alerts?: AlertTexts;
  /** The emails that it sends, which the operators can change as those of the core. */
  emails?: EmailSet;
  build(core: FeatureContext<Settings, Own>): FeatureParts<Services, Own>;
  routes?: FeatureRoutes<Services>;
}

/** The same, once the types of the module are left out. */
export type AnyFeature = FeatureServer<Record<string, unknown>, object, object>;

/** @param names Every table of the module. @returns Them, with the type of each one. */
export function ownTables<Own extends object>(...names: (keyof Own & string)[]): TableNames<Own> {
  return { names };
}

/**
 * Describe the server part of a feature. Its `server.ts` exports the result by default.
 *
 * @param definition The module, which gives their type to the settings.
 * @param server Its tables, its services and its routes.
 * @returns What the store builds it from.
 */
export function defineFeature<
  Settings extends z.ZodObject,
  Services extends object,
  Own extends object = object,
>(
  definition: ModuleDefinition<FeatureFamily, string, Settings>,
  server: FeatureServer<z.output<Settings>, Services, Own>,
): ModuleServer<FeatureFamily> {
  void definition;
  return () => server;
}

/** @param module A module. @returns Its server part; an empty one when it only has screens. */
export function featureOf({ create }: InstalledModule): AnyFeature {
  // A feature receives its services later: this only reads what it is made of.
  const server = create?.(undefined as unknown as ModuleContext) as AnyFeature | undefined;
  return server ?? { build: () => ({ services: {} }) };
}

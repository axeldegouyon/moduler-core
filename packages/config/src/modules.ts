import type { z } from "zod";
import type { PaymentAdapter } from "./payments.js";
import type {
  ContactResolver,
  ContentDeliveryNetwork,
  EventSink,
  MarketingGateway,
  TransactionalMailer,
} from "./ports.js";
import type { ConsentPurpose } from "./events.js";
import type { PackageScript } from "./scripts.js";
import type { StoreConfig } from "./settings.js";
import type { SupplierGateway } from "./supplier.js";

/** What the server part of a module is, by family. */
export interface ModuleAdapters {
  email: TransactionalMailer;
  marketing: MarketingGateway;
  analytics: EventSink;
  payment: PaymentAdapter;
  cdn: ContentDeliveryNetwork;
  supplier: SupplierGateway;
}

/** What a module does for a store. */
export type ModuleFamily = keyof ModuleAdapters;

/** The families, in the order the admin shows them. */
export const MODULE_FAMILIES = [
  "payment",
  "email",
  "marketing",
  "analytics",
  "supplier",
  "cdn",
] as const satisfies readonly ModuleFamily[];

/** The families of which a store uses one module at a time: turning one on turns the other off. */
export const SINGLE_FAMILIES = [
  "email",
  "marketing",
  "cdn",
] as const satisfies readonly ModuleFamily[];
export type SingleFamily = (typeof SINGLE_FAMILIES)[number];

/** What a family uses when none of its modules is turned on: it accepts everything, and does nothing. */
export const NO_MODULE = "none";

/** The addresses a page may reach for a tool. The browser blocks every other one. */
export interface Origins {
  script?: readonly string[];
  style?: readonly string[];
  connect?: readonly string[];
  image?: readonly string[];
  frame?: readonly string[];
}

/** The header in which a CDN reads the labels of a page. It takes it off before the visitor. */
export interface PageLabels {
  header: string;
  separator: string;
}

/**
 * What a module is and what it asks an operator. It holds no code of the service: the parts that
 * run are apart, in `server.ts` and in `browser.ts`.
 */
export interface ModuleDefinition<
  Family extends ModuleFamily = ModuleFamily,
  Name extends string = string,
  Settings extends z.ZodObject = z.ZodObject,
  Secret extends string = string,
> {
  family: Family;
  /** Its name in its family, in camel case, such as `smtp`. The database keeps it. */
  name: Name;
  /** Its name for people, such as "Google Ads". */
  title: string;
  /** What the admin asks about the account. None of it is a secret. */
  settings: Settings;
  /** The keys of the account, which are kept encrypted. It cannot be turned on without them. */
  secrets?: readonly Secret[];
  /** The keys that only some accounts have. */
  optionalSecrets?: readonly Secret[];
  /** Whether it only stands for a service during development, and does nothing real. */
  isSandbox?: boolean;
  /** The consents it needs, in the browser or on the server. Without any, everyone is counted. */
  purposes?(settings: z.output<Settings>): ConsentPurpose[];
  /** The addresses its script needs, in a store that sells to these countries. */
  origins?(settings: z.output<Settings>, store: { countries: readonly string[] }): Origins;
  /**
   * For a tool of a network that sells advertising: how the reports name what is spent there, such
   * as `google`. The files of the spending use it too.
   */
  adChannel?: string;
  /** For a CDN that forgets pages by label: how the store writes the labels of each page. */
  pageLabels?: PageLabels;
  /** For a payment: what customers know it by, such as "Visa". Shown before they pay. */
  methods?: readonly string[];
  /**
   * For a payment that can keep a card and charge it while the customer is away, as subscriptions
   * and one-click buy need. Its server part has `cards`.
   */
  keepsCards?: boolean;
  /**
   * For a payment that can pay affiliates: whether it pays an email address, which they type in,
   * or an account that they open on its own page.
   */
  payoutAccount?: "email" | "page";
  /** The settings its script receives. Everyone can read them. */
  forBrowser?(settings: z.output<Settings>): Record<string, unknown>;
}

/** What the server part of a module is built from. */
export interface ModuleContext<
  Settings extends z.ZodObject = z.ZodObject,
  Secret extends string = string,
> {
  /** The store, with its settings of now. */
  config: StoreConfig;
  /** What the operator typed in about the account. */
  settings: z.output<Settings>;
  /** The keys of the account; an optional one can be missing. */
  secrets: Readonly<Partial<Record<Secret, string>>>;
  /** Signs what the module gives to a person and reads back later, such as a link. */
  signingSecret: string;
  /** Finds who an event is about. */
  contacts: ContactResolver;
}

/** The server part of a module: it is built again when the store or its account changes. */
export type ModuleServer<Family extends ModuleFamily = ModuleFamily> = (
  context: ModuleContext,
) => ModuleAdapters[Family];

/** Where a store has its modules. */
export const MODULES_FOLDER = "local/modules";

/** A module that a store has in its `local/modules/` folder. */
export interface InstalledModule<Family extends ModuleFamily = ModuleFamily> {
  definition: ModuleDefinition<Family>;
  /** Missing when it only runs in the browser. */
  create?: ModuleServer<Family>;
  /** Prepares the database for it, and deletes its data. What every store has needs neither. */
  install?: PackageScript;
  remove?: PackageScript;
}

/** A module that is turned on, as everyone may see it. */
export interface ActiveModule {
  family: ModuleFamily;
  name: string;
  /** Its name for people. */
  title: string;
  purposes: readonly ConsentPurpose[];
  /** Whether it receives the store's events on the server. */
  receivesEvents: boolean;
  origins: Origins;
  pageLabels: PageLabels | null;
  /** What customers know a payment by. */
  methods: readonly string[];
  /** Whether a payment can keep a card and charge it later. */
  keepsCards: boolean;
  /** How it pays affiliates, or null when it does not. */
  payoutAccount: "email" | "page" | null;
  /** What its script receives, or null when it has none. */
  browserSettings: Readonly<Record<string, unknown>> | null;
}

/** The names Moduler gives to its own deliveries of events. */
const RESERVED = new Set(["email", "marketing", "webhook"]);

/**
 * Describe a module. Its `index.ts` exports the result by default.
 *
 * @param definition The module.
 * @returns The same definition, with its exact type.
 * @throws {Error} If its name is not in camel case, or is one of Moduler's.
 */
export function defineModule<
  const Family extends ModuleFamily,
  const Name extends string,
  Settings extends z.ZodObject,
  const Secret extends string = never,
>(
  definition: ModuleDefinition<Family, Name, Settings, Secret>,
): ModuleDefinition<Family, Name, Settings, Secret> {
  const { family, name } = definition;
  if (!/^[a-z][a-zA-Z0-9]*$/.test(name)) {
    throw new Error(`"${name}" must be in camel case to name a module`);
  }
  if (name === NO_MODULE || (family === "analytics" && RESERVED.has(name))) {
    throw new Error(`"${name}" is a name of Moduler`);
  }
  return definition;
}

/**
 * Describe the server part of a module. Its `server.ts` exports the result by default.
 *
 * @param definition The module, which gives their type to the settings and the keys.
 * @param create Builds the adapter of the family.
 * @returns The same function.
 */
export function defineServer<
  Family extends ModuleFamily,
  Settings extends z.ZodObject,
  Secret extends string,
>(
  definition: ModuleDefinition<Family, string, Settings, Secret>,
  create: (context: ModuleContext<Settings, Secret>) => ModuleAdapters[Family],
): ModuleServer<Family> {
  void definition;
  // The settings are checked with the same schema before the module is built.
  return create as unknown as ModuleServer<Family>;
}

/** What an operator typed in about a module. */
export interface ModuleAccount {
  settings: Readonly<Record<string, unknown>>;
  secrets: Readonly<Record<string, string>>;
}

/**
 * Check what an operator typed in about a module.
 *
 * @param definition The module.
 * @param account Its settings and its keys.
 * @returns The settings with their defaults, and one line per problem. The value of a key is never
 *   in a problem.
 */
export function checkAccount(
  definition: ModuleDefinition,
  { settings, secrets }: ModuleAccount,
): { settings: Record<string, unknown>; problems: string[] } {
  const parsed = definition.settings.safeParse(settings);
  const problems = parsed.success
    ? []
    : parsed.error.issues.map(({ path, message }) => `${path.join(".") || "settings"}: ${message}`);
  for (const name of definition.secrets ?? []) {
    if (!secrets[name]?.trim()) problems.push(`${name}: is required`);
  }
  return { settings: parsed.success ? parsed.data : { ...settings }, problems };
}

/**
 * Describe a module that is turned on, for the pages of the store.
 *
 * @param module The module.
 * @param settings Its settings, already checked.
 * @param store The countries the store sells to.
 * @returns What everyone may see of it.
 */
export function describeActive(
  { definition, create }: InstalledModule,
  settings: Record<string, unknown>,
  store: { countries: readonly string[] },
): ActiveModule {
  const { family, name, title, purposes, origins, pageLabels, methods, forBrowser } = definition;
  return {
    family,
    name,
    title,
    purposes: purposes?.(settings) ?? [],
    receivesEvents: family === "analytics" && create !== undefined,
    origins: origins?.(settings, store) ?? {},
    pageLabels: pageLabels ?? null,
    methods: methods ?? [],
    keepsCards: definition.keepsCards ?? false,
    payoutAccount: definition.payoutAccount ?? null,
    browserSettings: forBrowser?.(settings) ?? null,
  };
}

/**
 * Find a module that is turned on.
 *
 * @param config The store config.
 * @param family Its family.
 * @param name Its name; any module of the family when it is left out.
 * @returns The module, or undefined.
 */
export function findModule(
  config: { modules: readonly ActiveModule[] },
  family: ModuleFamily,
  name?: string,
): ActiveModule | undefined {
  return config.modules.find((one) => one.family === family && (!name || one.name === name));
}

/** @param config What is known of the store. @returns The payments that keep cards. */
export function cardModules(config: { modules: readonly ActiveModule[] }): ActiveModule[] {
  return config.modules.filter(({ family, keepsCards }) => family === "payment" && keepsCards);
}

/**
 * Name the folder of a module, in the `local/modules/` folder of a store: `payment-paypal`, or
 * `analytics-google-tag` for the analytics module "googleTag".
 *
 * @param module Its family and its name.
 * @returns The name of the folder.
 */
export function moduleFolder({ family, name }: { family: ModuleFamily; name: string }): string {
  return `${family}-${name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/** What the server part of a given module is built from. */
export type ContextOf<Definition> =
  Definition extends ModuleDefinition<ModuleFamily, string, infer Settings, infer Secret>
    ? ModuleContext<Settings, Secret>
    : never;

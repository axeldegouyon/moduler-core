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
import type { Sections } from "./addresses.js";
import type { PageRole } from "./pages.js";
import type { ByLanguage } from "./text.js";
import type { PackageScript } from "./scripts.js";
import type { StoreConfig } from "./settings/index.js";
import type { SupplierGateway } from "./supplier.js";

/** What the server part of a module is, by family. */
export interface ModuleAdapters {
  /** A feature that a store can do without. `defineFeature` of `@moduler/core/module` builds it. */
  feature: object;
  /** A feature that brings a kind of product, which has the name of the module. */
  product: object;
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
  "product",
  "feature",
  "payment",
  "email",
  "marketing",
  "analytics",
  "supplier",
  "cdn",
] as const satisfies readonly ModuleFamily[];

/** The families whose modules are built by `defineFeature`: they have tables, routes and screens. */
export const FEATURE_FAMILIES = ["product", "feature"] as const satisfies readonly ModuleFamily[];
export type FeatureFamily = (typeof FEATURE_FAMILIES)[number];

/** @param module A module. @returns Whether it is a feature, rather than a service. */
export const isFeature = ({ family }: { family: ModuleFamily }): boolean =>
  (FEATURE_FAMILIES as readonly ModuleFamily[]).includes(family);

/** The families of which a store uses one module at a time: turning one on turns the other off. */
export const SINGLE_FAMILIES = ["email"] as const satisfies readonly ModuleFamily[];

/** The name of the choice of no module in a family. */
export const NO_MODULE = "none";

/** The addresses a page may reach for a tool. The browser blocks every other one. */
export interface Origins {
  script?: readonly string[];
  style?: readonly string[];
  connect?: readonly string[];
  image?: readonly string[];
  frame?: readonly string[];
}

/** What another module gives, without which a feature stays off: a payment that keeps cards. */
export type ModuleNeed = "cards";

/**
 * Who works in a part of the admin. `care`: everyone. `shared`: managers, while support only
 * reads. `management`: managers. `owners`: nobody else.
 */
export type AdminAccess = "care" | "shared" | "management" | "owners";

/** A line to add to the DNS. A `PTR` is set where the address of the server was rented. */
export interface DnsRecord {
  type: "TXT" | "PTR";
  name: string;
  value: string;
}

/** An event that a module publishes. */
export interface ModuleEvent {
  /** Every property that it may have, made of `eventFields`. */
  properties: z.ZodObject;
  /**
   * Whether it runs an order or a contract, rather than telling how someone behaves. The webhooks
   * of the operations receive it without a consent.
   */
  isOperation?: boolean;
}

/** What a module knows of the store that it is in. */
export interface StoreAround {
  regions: readonly { currency: string; countries: readonly string[] }[];
  modules: readonly ActiveModule[];
}

/** The header in which a CDN reads the labels of a page. It takes it off before the visitor. */
export interface PageLabels {
  header: string;
  separator: string;
}

/** What the store needs to know of a kind of product, whatever its module does with it. */
export interface ProductKindAbout {
  /** Whether it goes to an address, with a price and a delay that the customer chooses. */
  isDelivered: boolean;
  /**
   * Whether it cannot be published without its safety information, as the EU Regulation 2023/988
   * asks of what people buy at a distance.
   */
  needsSafety: boolean;
  /**
   * From when a customer can withdraw during the period of the store: `delivery`, `order`, or
   * `never`, as for a service at a given date.
   */
  withdrawal: "delivery" | "order" | "never";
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
  /** The keys that the store makes by itself when they are missing, such as one that signs. */
  makeSecrets?: Readonly<Partial<Record<Secret, () => string>>>;
  /** What the operator adds to the DNS of the store for it to work. */
  dnsRecords?(account: {
    settings: z.output<Settings>;
    secrets: Readonly<Partial<Record<Secret, string>>>;
    /** The address that the emails of the store come from. */
    fromAddress: string;
  }): DnsRecord[];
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
  /**
   * For the family `product`, whose modules each bring a kind of product with their own name. A
   * store has at least one. Its server part says how the products are sold and what follows an order.
   */
  productKind?: ProductKindAbout;
  /** For a feature: what it cannot work without. */
  needs?: readonly ModuleNeed[];
  /**
   * For a feature: who may use the parts of its admin, by the first word of their address after
   * the name of the module. The others are for managers.
   */
  access?: Readonly<Record<string, AdminAccess>>;
  /**
   * For a feature with pages in the shop: the first word of the address of each one, with its
   * words in the other languages. No page of the store can take them.
   */
  addresses?: Sections;
  /**
   * What the pages that the law asks for say about it, such as its cookies. A new store has it in
   * its first drafts. A text can show the settings of `forBrowser`: `{{subscriptions.noticeDays}}`.
   */
  pages?: ByLanguage<Readonly<Partial<Record<PageRole, string>>>>;
  /** For a feature: the events that it publishes, by name. */
  events?: Readonly<Record<string, ModuleEvent>>;
  /**
   * Checks what a schema cannot: the settings that go together, or with the rest of the store.
   *
   * @returns One line per problem, starting with the name of the setting.
   */
  check?(settings: z.output<Settings>, store: StoreAround): string[];
  /** The values that some settings accept, when they depend on the other modules of the store. */
  options?(
    store: StoreAround,
  ): Readonly<Record<string, readonly { value: string; title: string }[]>>;
  /** The settings that the pages of the shop use. Everyone can read them. */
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
/** Where the admin of a store is built, with its modules, and where the core reads it. */
export const ADMIN_FOLDER = "apps/core/.admin";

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
  /** The first words of the addresses of its pages. */
  addresses: Sections;
  /** What customers know a payment by. */
  methods: readonly string[];
  /** Whether a payment can keep a card and charge it later. */
  keepsCards: boolean;
  /** How it pays affiliates, or null when it does not. */
  payoutAccount: "email" | "page" | null;
  /** What kind of product it brings, or null when it brings none. */
  productKind: ProductKindAbout | null;
  /** What its script receives, or null when it has none. */
  browserSettings: Readonly<Record<string, unknown>> | null;
}

/** The names Moduler gives to its own deliveries of events. */
const RESERVED = new Set(["email", "webhook"]);

/**
 * Describe a module. Its `index.ts` exports the result by default.
 *
 * @param definition The module.
 * @returns The same definition, with its exact type.
 * @throws {Error} If its name is not in camel case, or is one of Moduler's, or if it brings a kind
 *   of product outside of the family `product`.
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
  const isAmbiguous = MODULE_FAMILIES.some((one) => new RegExp(`^${one}([A-Z]|$)`).test(name));
  if (
    name === NO_MODULE ||
    (family === "analytics" && RESERVED.has(name)) ||
    (family === "feature" && isAmbiguous)
  ) {
    throw new Error(`"${name}" is a name of Moduler`);
  }
  if ((family === "product") !== Boolean(definition.productKind)) {
    throw new Error(`"${name}": the family "product" and "productKind" go together`);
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
    addresses: definition.addresses ?? {},
    methods: methods ?? [],
    keepsCards: definition.keepsCards ?? false,
    payoutAccount: definition.payoutAccount ?? null,
    productKind: definition.productKind ?? null,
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

/** @param config The store config. @param folder The folder of a feature, such as `reviews`. @returns Whether it is on. */
export function hasFeature(config: { modules: readonly ActiveModule[] }, folder: string): boolean {
  return config.modules.some((one) => isFeature(one) && moduleFolder(one) === folder);
}

/**
 * Tell what a feature lacks to work.
 *
 * @param definition The feature.
 * @param config The modules that are turned on.
 * @returns What is missing; empty when it can be turned on.
 */
export function missingNeeds(
  { needs = [] }: Pick<ModuleDefinition, "needs">,
  config: { modules: readonly ActiveModule[] },
): ModuleNeed[] {
  const has: Record<ModuleNeed, boolean> = {
    cards: cardModules(config).length > 0,
  };
  return needs.filter((need) => !has[need]);
}

/** @param config What is known of the store. @returns The modules that bring a kind of product. */
export function productKinds(config: { modules: readonly ActiveModule[] }): ActiveModule[] {
  return config.modules.filter(({ productKind }) => productKind);
}

/** @param config What is known of the store. @returns The payments that keep cards. */
export function cardModules(config: { modules: readonly ActiveModule[] }): ActiveModule[] {
  return config.modules.filter(({ family, keepsCards }) => family === "payment" && keepsCards);
}

/**
 * Name the folder of a module, in the `local/modules/` folder of a store: `payment-paypal`,
 * `analytics-google-tag` for the analytics module "googleTag", or `reviews` for a feature.
 *
 * @param module Its family and its name.
 * @returns The name of the folder.
 */
export function moduleFolder({ family, name }: { family: ModuleFamily; name: string }): string {
  const words = name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  return family === "feature" ? words : `${family}-${words}`;
}

/** What the server part of a given module is built from. */
export type ContextOf<Definition> =
  Definition extends ModuleDefinition<ModuleFamily, string, infer Settings, infer Secret>
    ? ModuleContext<Settings, Secret>
    : never;

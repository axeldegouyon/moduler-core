import {
  cardModules,
  consentPurposes,
  findModule,
  isFeature,
  moduleFolder,
  type StorefrontConfig,
  storeUrl,
} from "@moduler/contracts";
import type { TrackingPurpose } from "@moduler/contracts/browser";

/** What the browser part of a module needs. */
export interface BrowserModule {
  /** Its folder in `local/modules/`, where its code is. */
  folder: string;
  settings: Readonly<Record<string, unknown>>;
}

/** The part of the store config the browser may read. */
export interface PublicConfig {
  storeName: string;
  storeUrl: string;
  supportEmail: string;
  locales: string[];
  defaultLocale: string;
  regions: {
    id: string;
    currency: string;
    countries: string[];
    defaultLocale: string;
    paymentProviders: string[];
  }[];
  /** The payments that keep cards for later charges: their name for people, by module. */
  cardKeepers: Readonly<Record<string, string>>;
  /** The payment modules, by name. */
  payments: Record<string, BrowserModule>;
  /** What customers know the payments by, such as "Visa". */
  paymentMethods: string[];
  payLaterMinimum: number | null;
  returnDays: number;
  /** The feature modules that are on, by folder, with what each one lets browsers know. */
  features: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** The tools that measure visits in the browser. */
  trackers: BrowserModule[];
  /** What the visitor is asked, in this order. Empty when nothing needs their consent. */
  consentPurposes: TrackingPurpose[];
  /** The purposes of the tools that receive the browsing events from the backend. */
  serverPurposes: TrackingPurpose[];
  /** Whether nobody can order for now. */
  isCheckoutDisabled: boolean;
  oneClickBuy: boolean;
  /** What the page of a product offers, and whether the cart has a page. */
  cart: Pick<StorefrontConfig["cart"], "buttons" | "page">;
  /** How long a sign-in link works. */
  signInMinutes: number;
  /** Days before the choice of trackers is asked again. */
  consentDays: number;
  /** Days before the email form is shown again. */
  emailFormRepeatDays: number;
}

/**
 * Pick what the browser may read from the store config.
 *
 * @param config The store config.
 * @returns The public part, listed key by key so that nothing else ever leaks.
 */
export function toPublicConfig(config: StorefrontConfig): PublicConfig {
  const { identity, payments, checkout, cart } = config;
  return {
    storeName: identity.name,
    storeUrl: storeUrl(config),
    supportEmail: identity.supportEmail,
    locales: config.locales,
    defaultLocale: config.defaultLocale,
    regions: config.regions.map((region) => ({
      id: region.id,
      currency: region.currency,
      countries: region.countries,
      defaultLocale: region.defaultLocale,
      paymentProviders: region.paymentProviders,
    })),
    cardKeepers: Object.fromEntries(cardModules(config).map(({ name, title }) => [name, title])),
    payments: Object.fromEntries(browserPartsOf(config, "payment")),
    paymentMethods: paymentMethodsOf(config),
    payLaterMinimum: payments.payLaterMinimum ?? null,
    returnDays: config.returns.windowDays,
    features: Object.fromEntries(
      config.modules.flatMap((module) =>
        isFeature(module) ? [[moduleFolder(module), module.browserSettings ?? {}]] : [],
      ),
    ),
    trackers: browserPartsOf(config, "analytics").map(([, module]) => module),
    consentPurposes: consentPurposes(config).map(nameOf),
    serverPurposes: serverPurposesOf(config),
    isCheckoutDisabled: checkout.disabled,
    oneClickBuy: checkout.oneClickBuy && !checkout.disabled,
    cart: { buttons: cart.buttons, page: cart.page },
    signInMinutes: config.links.signInMinutes,
    consentDays: config.consent.validDays,
    emailFormRepeatDays: config.lifecycle.emailFormRepeatDays,
  };
}

/** @param purpose A purpose, as the backend names it. @returns Its name in the browser. */
const nameOf = (purpose: string) => purpose.toLowerCase() as TrackingPurpose;

/**
 * List how customers can pay, as they name it.
 *
 * @param config The store config.
 * @returns The names, such as "Visa", in the order of the regions.
 */
export function paymentMethodsOf(config: Pick<StorefrontConfig, "regions" | "modules">): string[] {
  const providers = new Set(config.regions.flatMap((region) => region.paymentProviders));
  return [...providers].flatMap((name) => findModule(config, "payment", name)?.methods ?? []);
}

/** @param config The store config. @param family A family. @returns What browsers load, by name. */
function browserPartsOf(
  { modules }: StorefrontConfig,
  family: "analytics" | "payment",
): [name: string, module: BrowserModule][] {
  return modules.flatMap((module) =>
    module.family === family && module.browserSettings
      ? [[module.name, { folder: moduleFolder(module), settings: module.browserSettings }]]
      : [],
  );
}

/**
 * List what the browsing events serve once the backend has them.
 *
 * @param config The store config.
 * @returns The purposes: marketing whenever visitors are asked for it, because campaigns and
 *   webhooks use the events, and analytics only when a tool receives them.
 */
export function serverPurposesOf(config: StorefrontConfig): TrackingPurpose[] {
  const isMeasured = config.modules.some(
    ({ receivesEvents, purposes }) => receivesEvents && purposes.includes("ANALYTICS"),
  );
  return consentPurposes(config)
    .filter((purpose) => purpose === "MARKETING" || isMeasured)
    .map(nameOf);
}

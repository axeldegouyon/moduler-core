import {
  cardModules,
  consentPurposes,
  findModule,
  moduleFolder,
  type StorefrontConfig,
  storeUrl,
} from "@moduler/config";
import type { TrackingPurpose } from "@moduler/config/browser";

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
  freeOver: Record<string, number>;
  subscriptions: { discountPercent: number } | null;
  /** The tools that measure visits in the browser. */
  trackers: BrowserModule[];
  /** What the visitor is asked, in this order. Empty when nothing needs their consent. */
  consentPurposes: TrackingPurpose[];
  /** The purposes of the tools that receive the browsing events from the backend. */
  serverPurposes: TrackingPurpose[];
  flags: { reviews: boolean; affiliates: boolean; oneClickBuy: boolean };
  attributionDays: number;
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
  const { identity, payments, flags, subscriptions } = config;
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
    freeOver: config.shipping.freeOver as Record<string, number>,
    subscriptions: flags.subscriptions ? { discountPercent: subscriptions.discountPercent } : null,
    trackers: browserPartsOf(config, "analytics").map(([, module]) => module),
    consentPurposes: consentPurposes(config).map(nameOf),
    serverPurposes: serverPurposesOf(config),
    flags: {
      reviews: flags.reviews,
      affiliates: flags.affiliates,
      oneClickBuy: flags.oneClickBuy,
    },
    attributionDays: config.affiliates.attributionWindowDays,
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

/**
 * Find the market of a locale. `fr-BE` is the region that delivers to Belgium; a locale
 * without a country is the region that uses it by default.
 *
 * @param config The regions and the default one, public or not.
 * @param locale The locale of the page.
 * @returns The region, the first one when nothing matches.
 */
export function regionOf<T extends { id: string; countries: string[]; defaultLocale: string }>(
  config: { regions: T[]; defaultRegion?: string },
  locale: string,
): T {
  const country = locale.split("-")[1]?.toLowerCase();
  const { regions, defaultRegion } = config;
  const main = regions.find((region) => region.id === defaultRegion) ?? regions[0]!;
  if (country) return regions.find((region) => region.countries.includes(country)) ?? main;
  if (main.defaultLocale === locale) return main;
  return regions.find((region) => region.defaultLocale === locale) ?? main;
}

import { z } from "zod";
import { CONSENT_PURPOSES, type ConsentPurpose } from "../events.js";
import { cardModules } from "../modules.js";
import { describeFields, type SchemaField, setAt } from "../schema.js";
import type { BaseConfig } from "../store-setup.js";
import { cartSettings } from "./cart.js";
import { checkoutSettings } from "./checkout.js";
import { emailSettings } from "./emails.js";
import { identitySettings } from "./identity.js";
import { linkSettings } from "./links.js";
import { lifecycleSettings } from "./marketing.js";
import { invoiceSettings, returnSettings } from "./orders.js";
import { paymentSettings } from "./payments.js";
import { priceSettings } from "./prices.js";
import { consentSettings, retentionSettings } from "./privacy.js";
import { securitySettings } from "./security.js";

/**
 * What an operator changes in the admin, one file per feature of the core with its limits and its
 * defaults. The database then holds every value, even a default one: an update that changes a
 * default changes no store that exists.
 */
const settingsSchema = z.strictObject({
  identity: identitySettings.prefault({}),
  emails: emailSettings.prefault({}),
  checkout: checkoutSettings.prefault({}),
  cart: cartSettings.prefault({}),
  prices: priceSettings.prefault({}),
  payments: paymentSettings.prefault({}),
  returns: returnSettings.prefault({}),
  invoices: invoiceSettings.prefault({}),
  lifecycle: lifecycleSettings.prefault({}),
  links: linkSettings.prefault({}),
  consent: consentSettings.prefault({}),
  retention: retentionSettings.prefault({}),
  security: securitySettings.prefault({}),
});

export type StoreSettings = z.output<typeof settingsSchema>;
/** The value of each setting, by its path, such as `returns.windowDays`. */
export type SettingValues = Readonly<Record<string, unknown>>;

export interface SettingDefinition extends SchemaField {
  /** What a new store starts with, or null. */
  default: unknown;
}

/** Raised when a value cannot be a setting of the store. */
export class SettingsError extends Error {
  /** @param problems One line per invalid setting, each starting with its path. */
  constructor(readonly problems: readonly string[]) {
    super(problems.join("; "));
    this.name = "SettingsError";
  }
}

/** Every setting, in the order the admin shows them. */
export const SETTINGS: readonly SettingDefinition[] = describeFields(settingsSchema).map(
  (field) => ({
    ...field,
    default: valueAt(settingsSchema.parse({}), field.key.split(".")) ?? null,
  }),
);

/** @param settings Settings. @param path The path of one. @returns Its value. */
function valueAt(settings: object, path: readonly string[]): unknown {
  return path.reduce<unknown>(
    (part, key) => (part as Record<string, unknown> | undefined)?.[key],
    settings,
  );
}

/** @returns The settings of a new store. */
export function defaultSettings(): StoreSettings {
  return settingsSchema.parse({});
}

/** @param settings Settings. @returns The value of each one, by its path; null when it has none. */
export function settingValues(settings: StoreSettings): Record<string, unknown> {
  return Object.fromEntries(
    SETTINGS.map(({ key }) => [key, valueAt(settings, key.split(".")) ?? null]),
  );
}

/** @param values Values by path. @returns The object they describe; a null value is left out. */
function nest(values: SettingValues): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value !== null && value !== undefined) setAt(root, key.split("."), value);
  }
  return root;
}

/**
 * Read stored values. One that is missing or that this version no longer accepts gets its
 * default, because a store must open after an update.
 *
 * @param values The stored values, by path.
 * @returns The settings, and the paths whose stored value was not accepted.
 */
export function readSettings(values: SettingValues): {
  settings: StoreSettings;
  refused: string[];
} {
  const known: Record<string, unknown> = {};
  const refused: string[] = [];
  for (const { key } of SETTINGS) {
    const value = values[key];
    if (value === null || value === undefined) continue;
    if (settingsSchema.safeParse(nest({ [key]: value })).success) known[key] = value;
    else refused.push(key);
  }
  return { settings: settingsSchema.parse(nest(known)), refused };
}

/**
 * Change settings, and check them together with the rest of the store.
 *
 * @param base What is known of the store besides its settings.
 * @param current The settings before.
 * @param changes The new values, by path; null empties an optional one, or gives a default back.
 * @returns The settings after.
 * @throws {SettingsError} If a path is unknown or a value is refused; the message names each one.
 */
export function changeSettings(
  base: BaseConfig,
  current: StoreSettings,
  changes: SettingValues,
): StoreSettings {
  const known = new Set(SETTINGS.map(({ key }) => key));
  const unknown = Object.keys(changes).filter((key) => !known.has(key));
  if (unknown.length > 0) {
    throw new SettingsError(unknown.map((key) => `${key}: is not a setting`));
  }
  const result = settingsSchema.safeParse(nest({ ...settingValues(current), ...changes }));
  if (!result.success) {
    throw new SettingsError(
      result.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`),
    );
  }
  const problems = problemsOf(base, result.data, changes);
  if (problems.length > 0) throw new SettingsError(problems);
  return result.data;
}

/**
 * Check what a schema cannot: the settings that go together.
 *
 * @param base The rest of the store.
 * @param settings Valid settings.
 * @param changes What has just changed. What depends on the server is only checked there, so
 *   that a service that was removed does not block every other change.
 * @returns One line per problem.
 */
function problemsOf(base: BaseConfig, settings: StoreSettings, changes: SettingValues): string[] {
  const { lifecycle, retention } = settings;
  const problems: string[] = [];
  const [first, second, third] = lifecycle.abandonedCartHours;
  if (!(first < second && second < third)) {
    problems.push("lifecycle.abandonedCartHours: must increase from one step to the next");
  }
  // The events tell what was already sent, so they must outlive every delay counted from them.
  const { lostCartDays, browseAbandonedHours, browseRepeatDays } = lifecycle;
  const eventDays = Math.max(lostCartDays, browseAbandonedHours / 24, browseRepeatDays) + 3;
  if (retention.eventDays < eventDays) {
    problems.push(
      `retention.eventDays: must be at least ${Math.ceil(eventDays)} with these reminders`,
    );
  }
  if (retention.abandonedCartDays < lostCartDays + 3) {
    problems.push("retention.abandonedCartDays: must be longer than lifecycle.lostCartDays");
  }
  if (changes["checkout.oneClickBuy"] === true && cardModules(base).length === 0) {
    problems.push("checkout.oneClickBuy: needs a payment that keeps cards");
  }
  if (changes["checkout.disabled"] === false && !hasPayment(base)) {
    problems.push("checkout.disabled: needs a payment that is turned on");
  }
  const isAboutPrices = Object.keys(changes).some((key) => key.startsWith("prices."));
  return isAboutPrices ? [...problems, ...priceProblems(base, settings.prices)] : problems;
}

/** @param base The rest of the store. @returns Whether a payment is turned on. */
function hasPayment({ modules }: Pick<BaseConfig, "modules">): boolean {
  return modules.some(({ family }) => family === "payment");
}

/** @param base The rest of the store. @returns The currency of its default region. */
export function mainCurrency(base: Pick<BaseConfig, "regions" | "defaultRegion">): string {
  const { regions, defaultRegion } = base;
  return (regions.find(({ id }) => id === defaultRegion) ?? regions[0]!).currency;
}

/** @param base The rest of the store. @param prices How the prices are made. @returns One line per problem. */
function priceProblems(base: BaseConfig, prices: StoreSettings["prices"]): string[] {
  const { method, rates, roundTo, takeOff } = prices;
  const main = mainCurrency(base);
  const others = new Set(
    base.regions.map(({ currency }) => currency).filter((one) => one !== main),
  );
  const missing = method === "converted" ? [...others].filter((one) => !rates[one]) : [];
  const tooMuch = Object.keys(takeOff).filter(
    (one) => takeOff[one]! > 0 && takeOff[one]! >= (roundTo[one] ?? 0),
  );
  return [
    ...missing.map((one) => `prices.rates.${one}: is required to convert the prices`),
    ...tooMuch.map(
      (one) => `prices.takeOff.${one}: must be lower than the amount prices are rounded to`,
    ),
  ];
}

/** Everything about a store: its regions, its languages, its modules and its settings. */
export type StoreConfig = BaseConfig & StoreSettings;

/** The settings the storefront reads. None of them is about costs, or how the prices are made. */
export type PublicSettings = Pick<
  StoreSettings,
  | "identity"
  | "checkout"
  | "cart"
  | "returns"
  | "payments"
  | "lifecycle"
  | "links"
  | "consent"
  | "retention"
>;

/** What the storefront knows about a store. */
export type StorefrontConfig = BaseConfig & PublicSettings;

/**
 * Pick the settings that anyone may read.
 *
 * @param settings The settings.
 * @returns The public part, listed key by key so that nothing else ever leaks.
 */
export function publicSettings(settings: StoreSettings): PublicSettings {
  const { identity, checkout, cart, returns, payments, lifecycle } = settings;
  const { links, consent, retention } = settings;
  return { identity, checkout, cart, returns, payments, lifecycle, links, consent, retention };
}

/**
 * Put the settings together with the rest of the store. What needs a payment, or one that keeps
 * cards, stays off without it, whatever the database says.
 *
 * @param base What is known of the store besides its settings.
 * @param settings Its settings, all of them or those of the storefront.
 * @returns The whole config.
 */
export function withSettings<Settings extends PublicSettings>(
  base: BaseConfig,
  settings: Settings,
): BaseConfig & Settings {
  const { checkout } = settings;
  return {
    ...base,
    ...settings,
    identity: { ...base.identity, ...settings.identity },
    checkout: {
      disabled: checkout.disabled || !hasPayment(base),
      oneClickBuy: checkout.oneClickBuy && cardModules(base).length > 0,
    },
  };
}

/**
 * List what a store has to ask its visitors. Nothing is asked when nothing needs it.
 *
 * @param config The store config.
 * @returns The purposes, in the order they are shown.
 */
export function consentPurposes(
  config: Pick<StorefrontConfig, "modules" | "consent">,
): ConsentPurpose[] {
  const { modules, consent } = config;
  const needed = new Set<ConsentPurpose>([
    ...consent.purposes,
    ...modules.flatMap(({ purposes }) => purposes),
    // The browsing that starts a campaign.
    ...(modules.some(({ family }) => family === "marketing") ? (["MARKETING"] as const) : []),
  ]);
  return CONSENT_PURPOSES.filter((purpose) => needed.has(purpose));
}

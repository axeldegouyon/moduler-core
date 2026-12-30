import {
  type BaseConfig,
  cardModules,
  mainCurrency,
  SETTINGS,
  type SettingDefinition,
  SettingsError,
  type SettingValues,
  settingValues,
  type StoreConfig,
} from "@moduler/contracts";
import { invalid } from "../platform/errors.js";
import type { Prices } from "../prices/index.js";
import type { SettingsStore, StoreState } from "./store.js";

/** A setting, as the admin shows it. */
export interface SettingView extends SettingDefinition {
  value: unknown;
  /** Why it cannot be changed now: the store lacks a payment, or one that keeps cards. */
  locked: "NEEDS_CARDS" | "NEEDS_PAYMENT" | null;
  updated_at: Date | null;
}

interface Dependencies {
  state: StoreState;
  store: Pick<SettingsStore, "change" | "changedAt">;
  base: BaseConfig;
  config: StoreConfig;
  prices: Pick<Prices, "keepRules">;
  /** Draws again every page: each one shows a setting. */
  refreshShop: () => Promise<void>;
  logger: { info(message: string): void };
}

/** Lets operators read and change the settings. */
export class SettingsDesk {
  /** @param deps The settings, and who must hear about a change. */
  constructor(private readonly deps: Dependencies) {}

  /** @returns Every setting. */
  async list(): Promise<SettingView[]> {
    const { store, base, config } = this.deps;
    const changedAt = await store.changedAt();
    // What the store does: a feature that lacks its payment is off, whatever was chosen.
    const values = settingValues(config);
    const hasPayment = base.modules.some(({ family }) => family === "payment");
    const locks: Partial<Record<string, SettingView["locked"]>> = {
      ...(!hasPayment && { "checkout.disabled": "NEEDS_PAYMENT" }),
      ...(cardModules(base).length === 0 && { "checkout.oneClickBuy": "NEEDS_CARDS" }),
    };
    const askedFor = pricedPlaces(base);
    return SETTINGS.map((setting) => ({
      ...setting,
      ...(askedFor[setting.key] && { options: askedFor[setting.key] }),
      value: values[setting.key],
      locked: locks[setting.key] ?? null,
      updated_at: changedAt.get(setting.key) ?? null,
    }));
  }

  /**
   * Change settings, all of them or none.
   *
   * @param changes The new values.
   * @param operatorId Who changes them.
   * @returns What changed, for the log of the operators.
   * @throws {StoreError} If a value is wrong.
   */
  async change(changes: SettingValues, operatorId: string): Promise<string[]> {
    const { store, base, prices, refreshShop, logger } = this.deps;
    try {
      const { before, after } = await store.change(base, changes, operatorId);
      // The names only: a value can be the address of a person.
      logger.info(`Settings changed by ${operatorId}: ${Object.keys(changes).join(", ")}`);
      await prices.keepRules({ ...base, ...before }, { ...base, ...after });
      await refreshShop();
      return describe(Object.keys(changes), settingValues(before), settingValues(after));
    } catch (error) {
      if (error instanceof SettingsError) throw invalid(error.message);
      throw error;
    }
  }
}

/** @param base The store. @returns The currencies or the countries that each setting of the prices is about. */
function pricedPlaces(base: BaseConfig): Partial<Record<string, string[]>> {
  const currencies = [...new Set(base.regions.map(({ currency }) => currency))];
  return {
    "prices.rates": currencies.filter((one) => one !== mainCurrency(base)),
    "prices.countries": base.regions.flatMap(({ countries }) => countries),
    "prices.roundTo": currencies,
    "prices.takeOff": currencies,
  };
}

/** @param keys The settings. @param before Their values. @param after The new ones. @returns One line each. */
function describe(keys: string[], before: SettingValues, after: SettingValues): string[] {
  const text = (value: unknown) => (JSON.stringify(value) ?? "null").slice(0, 80);
  return keys.map((key) =>
    key.startsWith("identity.") ? key : `${key}: ${text(before[key])} → ${text(after[key])}`,
  );
}

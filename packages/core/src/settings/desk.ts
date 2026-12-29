import {
  type BaseConfig,
  CARD_FLAGS,
  cardModules,
  SETTINGS,
  type SettingDefinition,
  SettingsError,
  type SettingValues,
  settingValues,
} from "@moduler/config";
import { invalid } from "../platform/errors.js";
import type { SettingsStore, StoreState } from "./store.js";

/** A setting, as the admin shows it. */
export interface SettingView extends SettingDefinition {
  value: unknown;
  /** Why it cannot be changed now. */
  locked: "NEEDS_CARDS" | null;
  updated_at: Date | null;
  /** The names of its options, when they come from the modules. */
  titles?: Record<string, string>;
}

/** The setting whose choices are the modules that can pay the affiliates. */
const PAYERS = "affiliates.payouts.providers";

interface Dependencies {
  state: StoreState;
  store: Pick<SettingsStore, "change" | "changedAt">;
  base: BaseConfig;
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
    const { state, store, base } = this.deps;
    const changedAt = await store.changedAt();
    const values = settingValues(state.settings);
    const locked = new Set(
      cardModules(base).length > 0 ? [] : CARD_FLAGS.map((flag) => `flags.${flag}`),
    );
    const payers = base.modules.filter(({ payoutAccount }) => payoutAccount);
    const titles = Object.fromEntries(payers.map(({ name, title }) => [name, title]));
    return SETTINGS.map((setting) => ({
      ...setting,
      ...(setting.key === PAYERS && { options: Object.keys(titles), titles }),
      value: values[setting.key],
      locked: locked.has(setting.key) ? "NEEDS_CARDS" : null,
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
    const { store, base, refreshShop, logger } = this.deps;
    try {
      const { before, after } = await store.change(base, changes, operatorId);
      // The names only: a value can be the address of a person.
      logger.info(`Settings changed by ${operatorId}: ${Object.keys(changes).join(", ")}`);
      await refreshShop();
      return describe(Object.keys(changes), settingValues(before), settingValues(after));
    } catch (error) {
      if (error instanceof SettingsError) throw invalid(error.message);
      throw error;
    }
  }
}

/** @param keys The settings. @param before Their values. @param after The new ones. @returns One line each. */
function describe(keys: string[], before: SettingValues, after: SettingValues): string[] {
  const text = (value: unknown) => (JSON.stringify(value) ?? "null").slice(0, 80);
  return keys.map((key) =>
    key.startsWith("identity.") ? key : `${key}: ${text(before[key])} → ${text(after[key])}`,
  );
}

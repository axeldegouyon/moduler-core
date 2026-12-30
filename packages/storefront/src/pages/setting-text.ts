import { pageValue, type StorefrontConfig } from "@moduler/contracts";

/**
 * Get a setting as a page shows it.
 *
 * @param config The store config.
 * @param name The name of the setting, for example `returns.windowDays`.
 * @param locale The language of the page.
 * @returns Its value, or a dash when the store has none.
 */
export function settingText(config: StorefrontConfig, name: string, locale: string): string {
  const value = pageValue(config, name);
  return typeof value === "number" ? new Intl.NumberFormat(locale).format(value) : (value ?? "–");
}

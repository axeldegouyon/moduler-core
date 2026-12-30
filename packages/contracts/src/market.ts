/** @param locale A locale, such as `fr-BE`. @returns Its country in lower case; null when it names none. */
export const countryOf = (locale: string): string | null =>
  locale.split("-")[1]?.toLowerCase() ?? null;

/**
 * Find the region of a locale. `fr-BE` is the region that delivers to Belgium; a locale without a
 * country is the region that uses it by default.
 *
 * @param config The regions and the default one, public or not.
 * @param locale The locale of the page.
 * @returns The region, the default one when nothing matches.
 */
export function regionOf<T extends { id: string; countries: string[]; defaultLocale: string }>(
  config: { regions: T[]; defaultRegion?: string },
  locale: string,
): T {
  const country = countryOf(locale);
  const { regions, defaultRegion } = config;
  const main = regions.find((region) => region.id === defaultRegion) ?? regions[0]!;
  if (country) return regions.find((region) => region.countries.includes(country)) ?? main;
  if (main.defaultLocale === locale) return main;
  return regions.find((region) => region.defaultLocale === locale) ?? main;
}

/**
 * Choose the country of someone, until they type an address. The prices, the delivery estimate and
 * the checkout all ask here, so that another way to guess it reaches them together.
 *
 * @param countries The countries of the region.
 * @param guesses What may tell it, the surest first.
 * @returns The first guess that the region delivers to, or else its first country.
 */
export const countryIn = (
  countries: readonly string[],
  ...guesses: readonly (string | null | undefined)[]
): string => guesses.find((code) => code && countries.includes(code)) ?? countries[0]!;

/**
 * Find who reads a page, for its prices.
 *
 * @param config The regions and the default one, public or not.
 * @param locale The locale of the page.
 * @returns The region, its currency, and the country of the locale, or else the first of the region.
 */
export function marketOf<
  T extends { id: string; currency: string; countries: string[]; defaultLocale: string },
>(
  config: { regions: T[]; defaultRegion?: string },
  locale: string,
): { region: T; currency: string; country: string } {
  const region = regionOf(config, locale);
  const country = countryIn(region.countries, countryOf(locale));
  return { region, currency: region.currency, country };
}

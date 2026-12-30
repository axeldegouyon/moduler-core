import { countryCodeSchema, type StoreConfig, z } from "@moduler/sdk";
import type { ShippingMethodSpec, ShippingRateSpec } from "@moduler/sdk/service";

/** Heavier than any parcel a carrier takes from a shop. */
const MAX_WEIGHT_G = 1_000_000;

const daysSchema = z.strictObject({
  min: z.number().int().min(0).max(90),
  max: z.number().int().min(0).max(90),
});
const priceSchema = z.strictObject({
  /** Where it applies; empty for every country that has no price of its own. */
  countries: z.array(countryCodeSchema).max(300),
  /** The heaviest parcel it applies to, in grams, packaging included. */
  upToG: z.number().int().positive().max(MAX_WEIGHT_G),
  /** In the currency of the country's region, VAT included. */
  amount: z.number().min(0).max(100_000),
});
const methodSchema = z.strictObject({
  /** Links the method to the orders that chose it. It never changes. */
  code: z
    .string()
    .max(60)
    .regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(1).max(100),
  /** Working days to prepare a parcel, then to deliver it. */
  handling: daysSchema,
  transit: daysSchema,
  prices: z.array(priceSchema).min(1).max(100),
});

/** The shipping prices that a store writes itself, when no supplier gives them. */
export const ownRatesSchema = z.strictObject({
  methods: z
    .array(methodSchema)
    .min(1)
    .max(20)
    .default([
      {
        code: "standard",
        name: "Standard",
        handling: { min: 1, max: 2 },
        transit: { min: 2, max: 5 },
        prices: [{ countries: [], upToG: 30_000, amount: 4.9 }],
      },
    ]),
});

export type OwnRates = z.output<typeof ownRatesSchema>;

/**
 * List what is wrong with shipping prices, besides their form.
 *
 * @param rates The prices.
 * @param regions The regions of the store.
 * @returns One line per problem.
 */
export function ownRatesProblems({ methods }: OwnRates, regions: StoreConfig["regions"]): string[] {
  const problems: string[] = [];
  const sold = new Set(regions.flatMap(({ countries }) => countries));
  if (new Set(methods.map(({ code }) => code)).size !== methods.length) {
    problems.push("Two methods have the same code");
  }
  for (const { name, handling, transit, prices } of methods) {
    if (handling.min > handling.max || transit.min > transit.max) {
      problems.push(`${name}: the longest time is shorter than the shortest one`);
    }
    const unknown = prices.flatMap(({ countries }) => countries).filter((code) => !sold.has(code));
    if (unknown.length > 0) {
      problems.push(`${name}: the store does not sell to ${[...new Set(unknown)].join(", ")}`);
    }
    const seen = new Set<string>();
    for (const { countries, upToG } of prices) {
      for (const country of countries.length > 0 ? countries : ["*"]) {
        const key = `${country} ${upToG}`;
        if (seen.has(key)) problems.push(`${name}: two prices for the same country and weight`);
        seen.add(key);
      }
    }
  }
  return problems;
}

/**
 * Make the rate table that checkout reads from the prices of the store.
 *
 * @param rates The prices.
 * @param regions The regions of the store, which give the currencies.
 * @returns The methods, and one rate per method, country and weight range.
 */
export function toRateTable(
  { methods }: OwnRates,
  regions: StoreConfig["regions"],
): { methods: ShippingMethodSpec[]; rates: ShippingRateSpec[] } {
  const rates = methods.flatMap(({ code, handling, transit, prices }) =>
    regions.flatMap(({ currency, countries }) =>
      countries.flatMap((country) => {
        const own = prices.filter((price) => price.countries.includes(country));
        const chosen =
          own.length > 0 ? own : prices.filter((price) => price.countries.length === 0);
        return chosen
          .toSorted((a, b) => a.upToG - b.upToG)
          .map(({ upToG, amount }, index, all) => ({
            methodCode: code,
            countryCode: country,
            weightFromG: index === 0 ? 0 : all[index - 1]!.upToG + 1,
            // A rate stops before its end, and a parcel of exactly this weight is accepted.
            weightToG: upToG + 1,
            cost: { amount, currencyCode: currency },
            handlingDays: handling,
            transitDays: transit,
          }));
      }),
    ),
  );
  return { methods: methods.map(({ code, name }) => ({ code, name })), rates };
}

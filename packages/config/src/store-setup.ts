import { z } from "zod";
import type { ActiveModule } from "./modules.js";
import { countryCodeSchema, currencyCodeSchema, localeSchema } from "./money.js";

const text = z.string().trim().min(1).max(100);
const idSchema = z
  .string()
  .max(60)
  .regex(/^[a-z0-9-]+$/, "must be a lower-case slug");

const regionSchema = z.strictObject({
  /** The carts and the orders keep it. It never changes. */
  id: idSchema,
  name: text,
  currency: currencyCodeSchema,
  countries: z.array(countryCodeSchema).min(1),
  defaultLocale: localeSchema,
  /** Standard VAT rate per country, in percent. */
  vatRates: z.record(countryCodeSchema, z.number().min(0).max(100)),
  /** The rate of the products with the reduced class, where it is not the standard one. */
  reducedVatRates: z.record(countryCodeSchema, z.number().min(0).max(100)).default({}),
  /** How its customers pay, in the order they see. Empty: every payment module that is on. */
  paymentProviders: z.array(text).default([]),
});

/** Where the store sells, in which languages, and with which design. */
const setupSchema = z.strictObject({
  /** Names the store in the tools that several stores share. It never changes. */
  id: idSchema,
  /** The folder of `local/themes/` that draws the shop and the emails. */
  theme: idSchema,
  defaultLocale: localeSchema,
  /** The languages that visitors can read. */
  locales: z.array(localeSchema).min(1),
  /** The languages that operators are translating, which visitors do not see yet. */
  preparing: z.array(localeSchema).default([]),
  defaultRegion: idSchema,
  regions: z.array(regionSchema).min(1).max(50),
});

export type StoreSetup = z.output<typeof setupSchema>;
export type StoreSetupInput = z.input<typeof setupSchema>;
export type RegionSetup = StoreSetup["regions"][number];

/** Raised when the regions, the languages or the design of a store do not go together. */
export class SetupError extends Error {
  /** One line per problem, each starting with the path of what is wrong. */
  readonly problems: readonly string[];

  /** @param problems One line per problem. */
  constructor(problems: readonly string[]) {
    super(problems.join("; "));
    this.name = "SetupError";
    this.problems = problems;
  }
}

/** What a new store starts with, besides its id: one language, and one region of six countries. */
const NEW_STORE: Omit<StoreSetupInput, "id"> = {
  theme: "linen",
  defaultLocale: "en",
  locales: ["en"],
  defaultRegion: "eu",
  regions: [
    {
      id: "eu",
      name: "Europe",
      currency: "eur",
      countries: ["fr", "be", "de", "es", "it", "nl"],
      defaultLocale: "en",
      vatRates: { fr: 20, be: 21, de: 19, es: 21, it: 22, nl: 21 },
    },
  ],
};

/**
 * Describe a new store.
 *
 * @param id Its id.
 * @param answers What the operator said when they opened it, used instead of the samples.
 * @returns Its setup.
 * @throws {SetupError} If an answer does not go with the others.
 */
export function newSetup(id: string, answers: Partial<StoreSetupInput> = {}): StoreSetup {
  const { defaultLocale } = answers;
  const regions = NEW_STORE.regions.map((region) => ({
    ...region,
    ...(defaultLocale && { defaultLocale }),
  }));
  const locales = defaultLocale ? [defaultLocale] : NEW_STORE.locales;
  return checkSetup({ ...NEW_STORE, locales, regions, ...answers, id });
}

/**
 * Check the regions, the languages and the design of a store.
 *
 * @param input What comes from an operator or from the database.
 * @returns The setup, with its defaults.
 * @throws {SetupError} If something is missing or wrong; the message names each problem.
 */
export function checkSetup(input: unknown): StoreSetup {
  const parsed = setupSchema.safeParse(input);
  if (!parsed.success) {
    throw new SetupError(
      parsed.error.issues.map(({ path, message }) => `${path.join(".") || "setup"}: ${message}`),
    );
  }
  const setup = parsed.data;
  const problems = [...languageProblems(setup), ...regionProblems(setup)];
  if (problems.length > 0) throw new SetupError(problems);
  return setup;
}

/** @param setup A setup. @returns What is wrong with its languages. */
function languageProblems({ defaultLocale, locales, preparing }: StoreSetup): string[] {
  const problems: string[] = [];
  if (!locales.includes(defaultLocale)) problems.push("defaultLocale: must be one of the locales");
  const all = [...locales, ...preparing];
  if (new Set(all).size !== all.length) problems.push("locales: a language is there twice");
  return problems;
}

/** @param setup A setup. @returns What is wrong with its regions. */
function regionProblems({ defaultRegion, regions, locales }: StoreSetup): string[] {
  const problems: string[] = [];
  const ids = regions.map(({ id }) => id);
  if (!ids.includes(defaultRegion)) {
    problems.push("defaultRegion: must be the id of one of the regions");
  }
  if (new Set(ids).size !== ids.length) problems.push("regions: two regions have the same id");
  const seen = new Set<string>();
  regions.forEach((region, index) => {
    const at = `regions.${index}`;
    if (!locales.includes(region.defaultLocale)) {
      problems.push(`${at}.defaultLocale: must be one of the locales`);
    }
    for (const country of region.countries) {
      if (seen.has(country)) {
        problems.push(`${at}.countries: ${country} already belongs to another region`);
      }
      seen.add(country);
      if (region.vatRates[country] === undefined) {
        problems.push(`${at}.vatRates.${country}: is required`);
      }
    }
  });
  return problems;
}

/** What is known of a store besides its settings, as everyone may see it. */
export type BaseConfig = Omit<StoreSetup, "id"> & {
  identity: { id: string; domain: string };
  /** The modules that are turned on. */
  modules: readonly ActiveModule[];
};

/**
 * Put together the setup of a store, its address and the modules it uses.
 *
 * @param setup The setup.
 * @param domain The host name customers type.
 * @param modules The modules that are turned on, in the order customers see the payments.
 * @returns The config. The payments of a region that names none are all those turned on; one that
 *   is turned off is taken out.
 */
export function baseConfig(
  { id, regions, ...setup }: StoreSetup,
  domain: string,
  modules: readonly ActiveModule[],
): BaseConfig {
  const payments = modules.filter(({ family }) => family === "payment").map(({ name }) => name);
  return {
    ...setup,
    identity: { id, domain },
    regions: regions.map((region) => ({
      ...region,
      paymentProviders:
        region.paymentProviders.length > 0
          ? region.paymentProviders.filter((name) => payments.includes(name))
          : payments,
    })),
    modules,
  };
}

/**
 * Get the address of a store.
 *
 * @param config The store config.
 * @returns The address, without a final slash; HTTPS everywhere but on the developer's machine.
 */
export function storeUrl(config: { identity: { domain: string } }): string {
  const { domain } = config.identity;
  return `${domain.startsWith("localhost") ? "http" : "https"}://${domain}`;
}

/**
 * Find the market of a locale. `fr-BE` is the region that delivers to Belgium; a locale without a
 * country is the region that uses it by default.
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

/**
 * List the languages that operators write in.
 *
 * @param config The languages of a store.
 * @returns Those that visitors read, then those that are being prepared.
 */
export function editedLocales(config: Pick<BaseConfig, "locales" | "preparing">): string[] {
  return [...config.locales, ...config.preparing];
}

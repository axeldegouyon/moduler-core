import { z } from "zod";
import { countryCodeSchema, currencyCodeSchema } from "../money.js";
import { amount } from "./fields.js";

/** What the prices of the products are multiplied by, for each currency or each country. */
const factor = z.number().positive().max(1_000_000);

/**
 * Where the prices of the products come from: someone types one per currency, or only those of the
 * main currency, which the store converts. The main currency is the one of the default region.
 */
export const priceSettings = z.strictObject({
  method: z.enum(["price_per_currency", "converted"]).default("price_per_currency"),
  /** What one unit of the main currency is worth in each other currency. */
  rates: z.record(currencyCodeSchema, factor).meta({ field: "factors" }).default({}),
  /** What the prices of a country are multiplied by, whatever the method. */
  countries: z.record(countryCodeSchema, factor).meta({ field: "factors" }).default({}),
  /** A computed price becomes the closest multiple of this amount; never one that someone typed. */
  roundTo: z.record(currencyCodeSchema, amount.positive()).default({}),
  /** What is then taken off: 0.01 gives prices such as 9.99. */
  takeOff: z.record(currencyCodeSchema, amount).default({}),
});

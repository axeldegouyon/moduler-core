import { countryCodeSchema } from "@moduler/config";
import { z } from "@medusajs/framework/zod";
import { shortText } from "../../../../lib/http";

/** What an operator types in about a supplier. The module checks the settings and the keys. */
export const supplierSchema = z.strictObject({
  name: shortText,
  ship_from_country: countryCodeSchema,
  settings: z.record(z.string().max(64), z.unknown()).default({}),
  secrets: z.record(z.string().max(64), z.string().max(4000)).default({}),
});

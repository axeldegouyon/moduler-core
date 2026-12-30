import { z } from "zod";
import { countryCodeSchema } from "../money.js";
import { text } from "../schema.js";

/** @param zone A name such as `Europe/Paris`. @returns Whether it is a time zone. */
function isTimeZone(zone: string): boolean {
  try {
    return Boolean(new Intl.DateTimeFormat("en", { timeZone: zone }));
  } catch {
    return false;
  }
}

/** Who the store is. A new store has samples, which the operator replaces. */
export const identitySettings = z.strictObject({
  name: text.default("Sample Store"),
  supportEmail: z.email().default("support@example.com"),
  /** Decides which day it is for the store: its reports, its invoices, its reminders. */
  timeZone: text.refine(isTimeZone, "is not a time zone").default("Europe/Paris"),
  legalEntity: z
    .strictObject({
      name: text.default("Sample Company"),
      address: text.default("1 Example Street, 75001 Paris, France"),
      country: countryCodeSchema.default("fr"),
      registrationNumber: text.optional(),
      vatNumber: text.optional(),
    })
    .prefault({}),
});

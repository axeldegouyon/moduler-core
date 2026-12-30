import { z } from "zod";
import { days } from "./fields.js";

/** How long the links of the emails work. */
export const linkSettings = z.strictObject({
  orderStatusDays: days.default(90),
  cartDays: days.default(14),
  privacyRequestDays: days.default(2),
  signInMinutes: z.number().int().min(5).max(1440).default(30),
});

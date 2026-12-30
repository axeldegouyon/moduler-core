import { z } from "zod";
import { amount } from "./fields.js";

/** What the payments have in common. The account of each one is with its module. */
export const paymentSettings = z.strictObject({
  /** Cart value above which the buy-now-pay-later method is offered. */
  payLaterMinimum: amount.optional(),
});

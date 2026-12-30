import { z } from "@moduler/sdk";

const amount = z.number().nonnegative();

/** What an operator chooses, with what a new store starts with. */
export const settings = z.strictObject({
  /** What a payment costs, in percent of its amount. */
  paymentFeePercent: amount.default(1.5),
  /** What every payment costs besides, in the currency of the main region. */
  paymentFeeFixed: amount.default(0.25),
  /** What the returns take off the sales, in percent. */
  returnAllowancePercent: z.number().min(0).max(100).default(5),
  /** What an order must leave once its advertising is paid. */
  targetProfitPerOrder: amount.default(0),
  /** A product raises an alert when its advertising must bring more than this many times its cost. */
  breakEvenRoasAlert: z.number().positive().default(2.5),
  /** A product raises an alert when its margin is below, in percent. */
  marginFloorPercent: z.number().min(0).max(100).default(20),
});

export type ReportingSettings = z.output<typeof settings>;

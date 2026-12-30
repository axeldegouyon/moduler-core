import { z } from "@moduler/sdk";

const days = z.number().int().positive();

/** What an operator chooses, with what a new store starts with. */
export const settings = z.strictObject({
  /** What an affiliate earns on an order, unless they have a rate of their own: 0.1 is 10 %. */
  defaultCommissionRate: z.number().min(0).max(1).default(0.1),
  /** How long after a visit an order still counts for the link that brought the visitor. */
  attributionWindowDays: days.default(30),
  payoutSchedule: z.enum(["weekly", "monthly"]).default("monthly"),
  payoutMinimum: z.number().nonnegative().default(50),
  /** Whether the payouts leave without an operator who approves them. */
  payoutAutomatic: z.boolean().default(false),
  /** What pays the affiliates. Without any, an operator does. */
  payoutProviders: z.array(z.string().trim().min(1)).default([]),
  /** How long an affiliate stays signed in. */
  sessionDays: days.default(1),
});

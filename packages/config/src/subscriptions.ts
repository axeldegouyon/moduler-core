import { z } from "zod";

/** The days between two deliveries that a product offers: each one once, the shortest first. */
export const subscriptionIntervalsSchema = z
  .array(z.number().int().min(1).max(3650))
  .max(20)
  .transform((intervals) => [...new Set(intervals)].sort((a, b) => a - b));

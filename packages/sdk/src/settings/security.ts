import { z } from "zod";
import { days } from "./fields.js";

/** The limits that protect the store. */
export const securitySettings = z.strictObject({
  /** Requests a minute accepted from one address, on each sensitive endpoint. */
  requestsPerMinute: z.number().int().positive().default(30),
  customerSessionDays: days.default(30),
  /** Shortest password of an operator. */
  adminPasswordLength: z.number().int().min(12).max(128).default(12),
  /** Failed calls in a row after which a webhook endpoint is turned off. */
  webhookMaxFailures: z.number().int().positive().default(50),
});

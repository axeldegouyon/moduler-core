import { z } from "zod";
import { days, hours } from "./fields.js";

/** When the store writes again to its visitors and its customers. */
export const lifecycleSettings = z.strictObject({
  abandonedCartHours: z.tuple([hours, hours, hours]).default([1, 24, 72]),
  lostCartDays: days.default(7),
  browseAbandonedHours: hours.default(24),
  /** Days before the same product can be recalled to the same visitor. */
  browseRepeatDays: days.default(14),
  repurchaseDays: days.default(30),
  inactivityDays: days.default(30),
  inactivityOfferDays: days.default(7),
  suppressAfterDays: days.default(90),
  /** Days before a visitor who closed the email form sees it again. */
  emailFormRepeatDays: days.default(30),
});

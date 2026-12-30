import { z } from "zod";
import { CONSENT_PURPOSES } from "../events.js";
import { days } from "./fields.js";

/** What visitors are asked before they are followed. */
export const consentSettings = z.strictObject({
  /** Days before the visitor's choice of trackers is asked again. */
  validDays: days.default(182),
  /** What visitors are asked for, besides what the modules of the store need. */
  purposes: z.array(z.enum(CONSENT_PURPOSES)).default([]),
});

/** How long personal data is kept. */
export const retentionSettings = z.strictObject({
  emailDays: days.default(30),
  eventDays: days.default(30),
  webhookDays: days.default(30),
  /** Carts that never became an order. */
  abandonedCartDays: days.default(90),
  privacyRequestDays: days.default(1095),
  /** Proofs of consent. */
  consentDays: days.default(1825),
  /** What operators changed in the admin. */
  auditLogDays: days.default(365),
  /** Sign-ins and failed attempts. */
  authLogDays: days.default(183),
  orders: z
    .strictObject({
      /** Deletes the orders whose period has ended, every night. It cannot be undone. */
      automatic: z.boolean().default(false),
      /** Full years after the last change of an order. The law of the country sets the minimum. */
      years: z.number().int().min(1).max(50).default(10),
    })
    .prefault({}),
});

import { addDays, dayIn, startOfDay } from "../platform/day.js";

/**
 * Find when an order can no longer be withdrawn from. The period starts at delivery, and its last
 * day counts in full.
 *
 * @param deliveredAt When the last parcel was delivered.
 * @param windowDays The store's window, 14 days at least.
 * @param timeZone Where the store is.
 * @returns The first moment after the period.
 */
export function withdrawalEnd(deliveredAt: Date, windowDays: number, timeZone: string): Date {
  return startOfDay(timeZone, addDays(dayIn(timeZone, deliveredAt), windowDays + 1));
}

/**
 * Tell whether an order can still be withdrawn from: from the order until the end of the
 * store's window, which starts at delivery.
 *
 * @param deliveredAt When the last parcel was delivered, or null while on its way.
 * @param windowDays The store's window, 14 days at least.
 * @param timeZone Where the store is.
 * @param now The current time.
 * @returns True while the period is open.
 */
export function isWithdrawalOpen(
  deliveredAt: Date | null,
  windowDays: number,
  timeZone: string,
  now: Date,
): boolean {
  return !deliveredAt || now < withdrawalEnd(deliveredAt, windowDays, timeZone);
}

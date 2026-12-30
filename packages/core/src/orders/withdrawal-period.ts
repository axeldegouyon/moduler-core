import { addDays, dayIn, startOfDay } from "../platform/day.js";

/**
 * Find when an order can no longer be withdrawn from. The last day counts in full.
 *
 * @param from When the period starts: at the delivery, or at the order for some products.
 * @param windowDays The store's window, 14 days at least.
 * @param timeZone Where the store is.
 * @returns The first moment after the period.
 */
export function withdrawalEnd(from: Date, windowDays: number, timeZone: string): Date {
  return startOfDay(timeZone, addDays(dayIn(timeZone, from), windowDays + 1));
}

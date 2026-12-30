import { addDays } from "@moduler/sdk/feature";
import type { DayRange } from "@moduler/sdk/service";

export interface DateRange {
  /** ISO dates, without a time. */
  from: string;
  to: string;
}

/**
 * Add working days (Monday to Friday) to a day.
 *
 * @param start The first day, not counted.
 * @param workingDays How many working days to add.
 * @returns The resulting day.
 */
export function addWorkingDays(start: string, workingDays: number): string {
  let day = start;
  let remaining = workingDays;
  while (remaining > 0) {
    day = addDays(day, 1);
    const weekday = new Date(day).getUTCDay();
    if (weekday !== 0 && weekday !== 6) remaining -= 1;
  }
  return day;
}

/**
 * Estimate when an order placed on a given day is delivered.
 *
 * @param orderedOn The day of the order.
 * @param rate The supplier's handling and transit times.
 * @returns The first and last expected delivery dates.
 */
export function estimateDelivery(
  orderedOn: string,
  rate: { handlingDays: DayRange; transitDays: DayRange },
): DateRange {
  return {
    from: addWorkingDays(orderedOn, rate.handlingDays.min + rate.transitDays.min),
    to: addWorkingDays(orderedOn, rate.handlingDays.max + rate.transitDays.max),
  };
}

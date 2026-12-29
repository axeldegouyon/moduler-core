const DAY_MS = 86_400_000;
/** Building a format is slow, and a report asks for the day of each order. */
const formats = new Map<string, Intl.DateTimeFormat>();

/** @param timeZone A time zone. @param time A time. @returns The date and the time there, as `2026-01-31 14:05:00`. */
function clockIn(timeZone: string, time: Date): string {
  let format = formats.get(timeZone);
  if (!format) {
    // The Swedish format is the ISO one.
    format = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      dateStyle: "short",
      timeStyle: "medium",
    });
    formats.set(timeZone, format);
  }
  return format.format(time);
}

/** @param timeZone A time zone. @param time A time. @returns The day there, as `YYYY-MM-DD`. */
export function dayIn(timeZone: string, time: Date): string {
  return clockIn(timeZone, time).slice(0, 10);
}

/**
 * Add calendar days to a day.
 *
 * @param day The day, as `YYYY-MM-DD`.
 * @param days How many days to add; fewer than zero to go back.
 * @returns The resulting day.
 */
export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Find when a day starts somewhere. A day lasts 23 or 25 hours when the clocks change, so its end
 * is the start of the next one.
 *
 * @param timeZone The time zone.
 * @param day The day, as `YYYY-MM-DD`.
 * @returns Its first moment.
 */
export function startOfDay(timeZone: string, day: string): Date {
  const midnight = Date.parse(day);
  const startWith = (around: number) => {
    const clock = Date.parse(`${clockIn(timeZone, new Date(around)).replace(" ", "T")}Z`);
    return new Date(midnight - (clock - around));
  };
  // The clocks may change at midnight: the day then starts with the time of before or of after.
  const before = startWith(midnight - DAY_MS);
  const after = startWith(midnight + DAY_MS);
  const [first, second] = before < after ? [before, after] : [after, before];
  return dayIn(timeZone, first) === day ? first : second;
}

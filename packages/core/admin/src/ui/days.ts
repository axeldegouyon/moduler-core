/**
 * Moments of the store in a field of a form. The browser asks for a day and an hour without a time
 * zone: the operator reads and types those of the store, wherever they are.
 */

/** @param moment A moment. @param timeZone Where it is read. @returns The day and the hour there, such as `2026-12-29T09:30`. */
export function localMoment(moment: string | null, timeZone: string): string | null {
  if (!moment) return null;
  const parts = new Intl.DateTimeFormat("sv", {
    ...{ timeZone, year: "numeric", month: "2-digit", day: "2-digit" },
    ...{ hour: "2-digit", minute: "2-digit" },
  }).format(new Date(moment));
  return parts.replace(" ", "T");
}

/**
 * Read a day and an hour of the store.
 *
 * @param local What was typed, such as `2026-12-29T09:30`; nothing for no moment.
 * @param timeZone Where it is.
 * @returns The moment.
 */
export function momentOf(local: string | undefined, timeZone: string): string | null {
  if (!local) return null;
  const wanted = Date.parse(`${local}Z`);
  let moment = wanted;
  // The gap with UTC depends on the moment itself: the second time settles it around a clock change.
  for (let round = 0; round < 2; round += 1) {
    const shown = Date.parse(`${localMoment(new Date(moment).toISOString(), timeZone)}Z`);
    moment += wanted - shown;
  }
  return new Date(moment).toISOString();
}

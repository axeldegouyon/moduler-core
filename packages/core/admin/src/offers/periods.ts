/** When an offer counts: it may have no start and no end. */
interface Period {
  starts_at: string | null;
  ends_at: string | null;
}

/**
 * Say where an offer is.
 *
 * @param isOn Whether the operator turned it on.
 * @param period When it counts.
 * @returns The code of its status.
 */
export function stateOf(isOn: boolean, { starts_at, ends_at }: Period): string {
  if (!isOn) return "OFF";
  const now = Date.now();
  if (ends_at && Date.parse(ends_at) <= now) return "ENDED";
  return starts_at && Date.parse(starts_at) > now ? "PLANNED" : "ACTIVE";
}

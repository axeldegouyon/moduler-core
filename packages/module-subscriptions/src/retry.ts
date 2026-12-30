const DAY_MS = 86_400_000;

/**
 * Plan the next attempt of a failed charge, spread evenly over the store's retry period.
 *
 * @param attempts Attempts made so far, at least one.
 * @param schedule How often, and over how long.
 * @param now The current time.
 * @returns The next attempt, or null after the last one.
 */
export function nextChargeAttempt(
  attempts: number,
  { retryAttempts, retryDays }: { retryAttempts: number; retryDays: number },
  now: Date,
): Date | null {
  if (attempts >= retryAttempts) return null;
  return new Date(now.getTime() + (retryDays * DAY_MS) / (retryAttempts - 1));
}

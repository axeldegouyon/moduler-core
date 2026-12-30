import { createHash } from "node:crypto";
import { subjectIdSchema } from "@moduler/contracts";

/** The end of the emails that replace those of people whose data was erased. */
export const ERASED = "@erased.invalid";

/**
 * Derive a stable UUID from a seed, for events that must be published once.
 *
 * @param seed What makes the event unique, for example an order id and a step.
 * @returns The UUID.
 */
export function stableUuid(seed: string): string {
  const hex = createHash("sha256").update(seed).digest("hex");
  // Marks the value as a version 8 (custom) UUID.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Get the pseudonymous id of the visitor behind a record.
 *
 * @param subjectId The one that the browser gave, if any.
 * @param recordId The id of the record, used when the browser gave no valid one.
 * @returns The subject id.
 */
export function subjectOf(subjectId: string | null | undefined, recordId: string): string {
  const parsed = subjectIdSchema.safeParse(subjectId);
  return parsed.success ? parsed.data : stableUuid(`subject:${recordId}`);
}

import type { FulfilmentStage } from "@modulerjs/config";

/** `BY_HAND`: no supplier gets the order; the operators of the store say where it is. */
export const HANDOFF_STATUSES = [
  "PENDING",
  "SUBMITTED",
  "IN_MANUAL_QUEUE",
  "BY_HAND",
  "CANCELLED",
] as const;
export type HandoffStatus = (typeof HANDOFF_STATUSES)[number];

const ALLOWED: Record<HandoffStatus, readonly HandoffStatus[]> = {
  PENDING: ["SUBMITTED", "IN_MANUAL_QUEUE", "CANCELLED"],
  IN_MANUAL_QUEUE: ["SUBMITTED", "CANCELLED"],
  SUBMITTED: ["CANCELLED"],
  BY_HAND: ["CANCELLED"],
  CANCELLED: [],
};

/** Raised when a supplier order is asked for a transition its status does not allow. */
export class HandoffTransitionError extends Error {
  /**
   * @param from The current status.
   * @param to The refused status.
   */
  constructor(from: HandoffStatus, to: HandoffStatus) {
    super(`A supplier order cannot go from ${from} to ${to}`);
    this.name = "HandoffTransitionError";
  }
}

/**
 * Check a hand-off transition.
 *
 * @param from The current status.
 * @param to The requested status.
 * @returns The requested status.
 * @throws {HandoffTransitionError} If the transition is not allowed.
 */
export function transitionHandoff(from: HandoffStatus, to: HandoffStatus): HandoffStatus {
  if (!ALLOWED[from].includes(to)) throw new HandoffTransitionError(from, to);
  return to;
}

/**
 * Work out what becomes of the hand-off once somebody sets the stage of an order by hand. An
 * order that no supplier has yet is not sent any more, or it could be delivered twice.
 *
 * @param stage The stage they set.
 * @param isAtSupplier Whether a supplier has the order.
 * @returns The hand-off status.
 */
export function handoffByHand(stage: FulfilmentStage, isAtSupplier: boolean): HandoffStatus {
  if (stage === "CANCELLED") return "CANCELLED";
  return isAtSupplier ? "SUBMITTED" : "BY_HAND";
}

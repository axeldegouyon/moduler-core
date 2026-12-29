import type { FulfilmentStage, SupplierOrderSnapshot } from "@moduler/config";

const PROGRESS: readonly FulfilmentStage[] = ["RECEIVED", "PREPARING", "SHIPPED", "DELIVERED"];

/** @param stage Where an order is. @returns Whether its parcel has left. */
export const hasLeft = (stage: FulfilmentStage | null): boolean =>
  stage === "SHIPPED" || stage === "DELIVERED";

/**
 * Tell whether an order can go from a stage to another by itself. An operator may do more.
 *
 * @param from Where it is.
 * @param to Where the supplier says it is.
 * @returns Whether it goes forward. An order that was shipped cannot be cancelled.
 */
export function canMoveTo(from: FulfilmentStage | null, to: FulfilmentStage): boolean {
  if (from === "CANCELLED") return false;
  if (to === "CANCELLED") return !hasLeft(from);
  return from === null || PROGRESS.indexOf(to) > PROGRESS.indexOf(from);
}

/**
 * Compare what the supplier says with what the store knows.
 *
 * @param current What the store knows, and the last stage that the supplier gave.
 * @param snapshot What the supplier says now.
 * @returns The stage that is reached, if one is, and whether the supplier has just stopped.
 */
export function applySnapshot(
  current: {
    stage: FulfilmentStage | null;
    on_hold: boolean;
    supplier_stage: FulfilmentStage | null;
  },
  { stage, onHold }: Pick<SupplierOrderSnapshot, "stage" | "onHold">,
): { reached: FulfilmentStage | null; hasStopped: boolean } {
  // A stage that the supplier repeats is not news: an operator may have moved the order since.
  const isNews = stage && stage !== current.supplier_stage;
  return {
    reached: isNews && canMoveTo(current.stage, stage) ? stage : null,
    hasStopped: onHold && !current.on_hold,
  };
}

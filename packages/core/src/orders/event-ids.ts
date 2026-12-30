import type { FulfilmentStage } from "@moduler/contracts";
import { stableUuid } from "../platform/subject.js";

/**
 * Name the event of an order that is placed. The browser sends the same id to the tools of the
 * store, which then count the order once.
 *
 * @param cartId The cart that became the order.
 * @returns The id of the event.
 */
export const placedEventId = (cartId: string): string => stableUuid(`order.placed:${cartId}`);

/**
 * Name the event of a stage. An operator may move an order back, and it then reaches a stage again.
 *
 * @param orderId The order.
 * @param stage The stage.
 * @param timesBefore How many times it reached it before.
 * @returns The id of the event.
 */
export function stageEventId(orderId: string, stage: FulfilmentStage, timesBefore = 0): string {
  const again = timesBefore > 0 ? `:${timesBefore}` : "";
  return stableUuid(`order.stage_changed:${orderId}:${stage}${again}`);
}

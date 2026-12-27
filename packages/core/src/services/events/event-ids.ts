import type { FulfilmentStage } from "@modulerjs/config";
import { stableUuid } from "../../lib/subject";

/**
 * Get the event id of a purchase. The storefront reads the same one from the order, so that
 * Meta counts the Pixel and the server event once.
 *
 * @param cartId The cart.
 * @returns The event id.
 */
export function orderPlacedEventId(cartId: string): string {
  return stableUuid(`order.placed:${cartId}`);
}

/**
 * Get the event id of a stage. An order reaches it again only after an operator moved it back.
 *
 * @param orderId The order.
 * @param stage The stage.
 * @param timesBefore How many times the order had already reached it.
 * @returns The event id.
 */
export function stageEventId(orderId: string, stage: FulfilmentStage, timesBefore = 0): string {
  const again = timesBefore > 0 ? `:${timesBefore}` : "";
  return stableUuid(`order.stage_changed:${orderId}:${stage}${again}`);
}

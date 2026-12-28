import type { Tracking } from "@moduler/config";
import { z } from "@medusajs/framework/zod";
import { shortText } from "../../../../lib/http";

/** A parcel, as an operator types it in. */
export const parcelSchema = z.strictObject({
  carrier: shortText,
  tracking_number: shortText,
  tracking_url: z.url({ protocol: /^https$/ }).optional(),
});

/** @param parcel What was typed in. @returns The parcel. */
export function toTracking(parcel: z.output<typeof parcelSchema>): Tracking {
  return {
    carrier: parcel.carrier,
    trackingNumber: parcel.tracking_number,
    ...(parcel.tracking_url && { trackingUrl: parcel.tracking_url }),
  };
}

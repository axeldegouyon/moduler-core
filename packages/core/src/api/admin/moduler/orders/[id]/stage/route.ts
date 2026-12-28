import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { FULFILMENT_STAGES } from "@moduler/config";
import { z } from "@medusajs/framework/zod";
import { actorId, parseInput } from "../../../../../../lib/http";
import { getRuntime } from "../../../../../../runtime";
import { parcelSchema, toTracking } from "../../parcel";

const schema = z.strictObject({
  stage: z.enum(FULFILMENT_STAGES),
  parcel: parcelSchema.optional(),
});

/** Set the stage of an order, whatever it is now and whoever delivers it. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { stage, parcel } = parseInput(schema, req.body);
  const { status } = await getRuntime(req.scope);
  await status.setByHand(
    req.params.id,
    { stage, ...(parcel && { parcel: toTracking(parcel) }) },
    actorId(req),
  );
  res.sendStatus(204);
}

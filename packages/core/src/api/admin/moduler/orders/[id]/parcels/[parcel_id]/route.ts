import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { parseInput } from "../../../../../../../lib/http";
import { getRuntime } from "../../../../../../../runtime";
import { parcelSchema } from "../../../parcel";

/** Correct the carrier, the number or the link of a parcel. The customer sees it at once. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const parcel = parseInput(parcelSchema, req.body);
  const { supply } = await getRuntime(req.scope);
  const [known] = await supply.listShipments({
    id: req.params.parcel_id,
    supplier_order: { order_id: req.params.id },
  } as never);
  if (!known) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This parcel does not exist");
  await supply.updateShipments({
    id: known.id,
    ...parcel,
    tracking_url: parcel.tracking_url ?? null,
  });
  res.sendStatus(204);
}

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";
import { getRuntime } from "../../../../../../runtime";
import { renderPackingSlip } from "../../../../../../services/documents/packing-slip";

/** Get the slip that goes in the parcel of an order, to print. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { orders, supply, config } = await getRuntime(req.scope);
  const order = await orders.read(req.params.id);
  if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, "This order does not exist");
  const [method] = await supply.listSupplierShippingMethods({
    supplier_code: order.shippingMethodCode,
  });
  const file = await renderPackingSlip({
    order,
    storeName: config.identity.name,
    timeZone: config.identity.timeZone,
    shippingMethod: method?.name ?? order.shippingMethodCode,
    locale: order.locale ?? config.defaultLocale,
  });
  res.setHeader("content-type", "application/pdf");
  res.setHeader("content-disposition", `inline; filename="packing-slip-${order.number}.pdf"`);
  res.setHeader("cache-control", "private, no-store");
  res.end(file);
}

import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { idText, parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";

const schema = z.object({
  order_id: idText.optional(),
  queue: z.stringbool().default(false),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

/** The orders that wait for an operator: to place at the supplier, or to prepare and ship. */
const QUEUE = {
  $or: [
    { handoff_status: "IN_MANUAL_QUEUE" },
    { handoff_status: "BY_HAND", stage: ["RECEIVED", "PREPARING"] },
  ],
};
const BY_OPERATORS = new Set(["IN_MANUAL_QUEUE", "BY_HAND"]);

/** List the orders with who delivers them. The queue holds those that wait for an operator. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { order_id, queue, limit, offset } = parseInput(schema, req.query);
  const { supply, suppliers, orders } = await getRuntime(req.scope);
  const [rows, count] = await supply.listAndCountSupplierOrders(
    { ...(order_id && { order_id }), ...(queue && QUEUE) } as never,
    {
      relations: [
        "lines",
        "lines.supplier_product",
        "shipments",
        "stage_events",
        "shipping_method",
      ],
      order: { created_at: "DESC" },
      take: limit,
      skip: offset,
    },
  );
  const placed = await orders.list({ id: rows.map((row) => row.order_id) });
  const byId = new Map(placed.map((order) => [order.id, order]));
  res.json({
    count,
    is_external: await suppliers.isExternal(),
    supplier_orders: rows.map((row) => {
      const order = byId.get(row.order_id);
      return {
        ...row,
        order_number: order?.number,
        items: (order?.lines ?? []).map(({ id, title, option, sku, quantity }) => ({
          id,
          title: option ? `${title} – ${option}` : title,
          sku,
          quantity,
        })),
        // Addresses are shown only for the orders that an operator places or ships.
        recipient: BY_OPERATORS.has(row.handoff_status) ? order?.recipient : undefined,
      };
    }),
  });
}

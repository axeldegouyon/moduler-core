import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { z } from "@medusajs/framework/zod";
import { idText, parseInput } from "../../../../lib/http";
import { getRuntime } from "../../../../runtime";

const schema = z.object({ supplier_id: idText.optional() });

/** Describe a supplier, the active one by default, with its methods and the mapped products. */
export async function GET(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const { supplier_id } = parseInput(schema, req.query);
  const { supply, suppliers } = await getRuntime(req.scope);
  const { id } = await suppliers.find(supplier_id);
  const supplier = await supply.retrieveSupplier(id, {
    relations: ["products", "shipping_methods", "shipping_methods.rates"],
  });
  // The keys of the account never leave the server.
  res.json({ supplier: { ...supplier, secrets: undefined } });
}

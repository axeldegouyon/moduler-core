import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { currencyCodeSchema } from "@moduler/config";
import { z } from "@medusajs/framework/zod";
import { idText, parseInput, readCsv, shortText } from "../../../../../lib/http";
import { getRuntime } from "../../../../../runtime";

const row = z.strictObject({
  sku: shortText,
  /** The same as in the store by default, such as for a store that ships its orders itself. */
  supplier_sku: shortText.optional(),
  unit_cost: z.coerce.number().nonnegative(),
  currency_code: currencyCodeSchema,
  stock: z
    .union([z.literal("").transform(() => null), z.coerce.number().int().min(0)])
    .nullable()
    .default(null),
});
const COST_COLUMNS = ["sku", "unit_cost", "currency_code"];
const rows = z.array(row).min(1).max(1000);
const schema = z.union([
  z.strictObject({ products: rows, supplier_id: idText.optional() }),
  z.strictObject({ csv: z.string().min(1).max(2_000_000), supplier_id: idText.optional() }),
]);

/** @param csv A file. @returns The columns it must have: only the costs, or a supplier's products. */
function columnsOf(csv: string): string[] {
  return csv.split("\n", 1)[0]!.includes("supplier_sku") ? Object.keys(row.shape) : COST_COLUMNS;
}

/** Map variants to supplier products with their cost and stock, by hand or from a CSV. */
export async function POST(req: MedusaRequest, res: MedusaResponse): Promise<void> {
  const body = parseInput(schema, req.body);
  const products =
    "csv" in body ? parseInput(rows, readCsv(body.csv, columnsOf(body.csv))) : body.products;
  res.json({
    products: await (
      await getRuntime(req.scope)
    ).supplierProducts.save(
      products.map(({ supplier_sku, ...product }) => ({
        ...product,
        supplier_sku: supplier_sku ?? product.sku,
      })),
      body.supplier_id,
    ),
  });
}

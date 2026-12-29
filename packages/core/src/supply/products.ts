import { sql } from "kysely";
import { anyOf, type Db } from "../platform/database.js";
import { newId } from "../platform/ids.js";
import type { SupplierProductRecord } from "./records.js";

/** What a variant is for a supplier. */
export type SupplierProductInput = Pick<
  SupplierProductRecord,
  "supplier_id" | "variant_id" | "supplier_sku" | "unit_cost" | "currency_code"
>;

/**
 * Say what variants are for a supplier.
 *
 * @param db The transaction.
 * @param rows The variants.
 * @param keepsCost Whether a cost that is already known stays: the supplier says it better.
 */
export async function linkSupplierProducts(
  db: Db,
  rows: readonly SupplierProductInput[],
  keepsCost = false,
): Promise<void> {
  if (rows.length === 0) return;
  await db
    .insertInto("supplier_product")
    .values(rows.map((row) => ({ id: newId("suprod"), ...row })))
    .onConflict((key) =>
      key.columns(["supplier_id", "variant_id"]).doUpdateSet({
        supplier_sku: sql`excluded.supplier_sku`,
        ...(!keepsCost && {
          unit_cost: sql`excluded.unit_cost`,
          currency_code: sql`excluded.currency_code`,
        }),
      }),
    )
    .execute();
}

/**
 * Read what variants are for the supplier who ships now.
 *
 * @param db The database.
 * @param variantIds The variants.
 * @returns The rows, for the variants that it has.
 */
export function readSupplierProducts(
  db: Db,
  variantIds: readonly string[],
): Promise<SupplierProductRecord[]> {
  return db
    .selectFrom("supplier_product as sold")
    .innerJoin("supplier", "supplier.id", "sold.supplier_id")
    .selectAll("sold")
    .where("supplier.is_active", "=", true)
    .where("supplier.deleted_at", "is", null)
    .where("sold.variant_id", "=", anyOf(variantIds))
    .execute();
}

/** @param db The database. @returns The supplier who ships now, if there is one. */
export async function activeSupplierId(db: Db): Promise<string | null> {
  const row = await db
    .selectFrom("supplier")
    .select("id")
    .where("is_active", "=", true)
    .where("deleted_at", "is", null)
    .executeTakeFirst();
  return row?.id ?? null;
}

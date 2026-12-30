import {
  anyOf,
  type OwnChanges,
  parseInput,
  type ProductFields,
  type SavedProduct,
  sql,
} from "@moduler/core/module";
import { currencyCodeSchema, z } from "@moduler/sdk";
import physicalModule from "./index.ts";
import type { Stock } from "./stock/stock.ts";
import { activeSupplierId, linkSupplierProducts, readSupplierProducts } from "./supply/products.ts";
import type { PhysicalDb as Db, PhysicalTables } from "./tables.ts";

/** What a file or a form says of a variant that is shipped. */
const variantSchema = z.strictObject({
  /** A bundle without one weighs what it holds. */
  weightG: z.number().int().min(0).max(1_000_000).nullable().optional(),
  /** The units of the main place; null when it is never out of stock. */
  stock: z.number().int().min(0).max(100_000_000).nullable().optional(),
  /** What it is for the supplier who ships now. */
  supplier: z
    .strictObject({
      sku: z.string().trim().min(1).max(200),
      unitCost: z.number().nonnegative(),
      currency: currencyCodeSchema,
    })
    .optional(),
});
type VariantInput = z.output<typeof variantSchema>;

interface Dependencies {
  changes: OwnChanges<PhysicalTables>;
  stock: Stock;
}

/** What the store knows of its products to ship them: their weight, their stock and their supplier. */
export class PhysicalFields {
  private readonly deps: Dependencies;

  /** @param deps The changes and the stock. */
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /**
   * Write what is said of the variants of a product.
   *
   * @param db The transaction.
   * @param product The product.
   * @throws {StoreError} If a value cannot be.
   */
  async save(db: Db, { kind, isImport, variants }: SavedProduct): Promise<void> {
    if (kind !== physicalModule.name) return;
    const given = variants.flatMap(({ id, isBundle, modules }) => {
      const fields = modules[physicalModule.name];
      if (fields === undefined && !isImport) return [];
      return [{ id, isBundle, fields: parseInput(variantSchema, fields ?? {}) }];
    });
    await this.#saveWeights(db, given);
    await this.#saveStock(db, given, isImport);
    const supplied = given.filter(({ fields }) => fields.supplier);
    const supplier_id = supplied.length > 0 ? await activeSupplierId(db) : null;
    if (!supplier_id) return;
    await linkSupplierProducts(
      db,
      supplied.map(({ id, fields: { supplier } }) => ({
        ...{ supplier_id, variant_id: id, supplier_sku: supplier!.sku },
        ...{ unit_cost: supplier!.unitCost, currency_code: supplier!.currency },
      })),
      // What the supplier said since then is right, and the file is not.
      isImport,
    );
  }

  /**
   * Read what {@link save} accepts, for the form of a product and for the files.
   *
   * @param db The database.
   * @param productIds The products.
   * @returns What is known, by product.
   */
  async read(db: Db, productIds: readonly string[]): Promise<Map<string, ProductFields>> {
    const place = await this.deps.stock.mainPlace(db);
    const variants = await db
      .selectFrom("variant")
      .innerJoin("product", "product.id", "variant.product_id")
      .leftJoin("variant_weight as own", "own.variant_id", "variant.id")
      .leftJoin("stock_level as level", (join) =>
        join.onRef("level.variant_id", "=", "variant.id").on("level.location_id", "=", place),
      )
      .select(["variant.id", "variant.product_id", "own.weight_g", "level.on_hand"])
      .select(sql<boolean>`level.variant_id is not null`.as("is_counted"))
      .select((row) =>
        row
          .exists(
            row
              .selectFrom("variant_component")
              .select("variant_id")
              .whereRef("variant_id", "=", "variant.id"),
          )
          .as("is_bundle"),
      )
      .where("variant.product_id", "=", anyOf(productIds))
      .where("product.kind", "=", physicalModule.name)
      .where("variant.deleted_at", "is", null)
      .execute();
    const supplied = await readSupplierProducts(
      db,
      variants.map(({ id }) => id),
    );
    const found = new Map<string, { variants: Record<string, VariantInput> }>();
    for (const { id, product_id, weight_g, on_hand, is_counted, is_bundle } of variants) {
      const known = found.get(product_id) ?? { variants: {} };
      found.set(product_id, known);
      const from = supplied.find(({ variant_id }) => variant_id === id);
      known.variants[id] = {
        ...(weight_g && { weightG: weight_g }),
        // A bundle is what its parts are.
        ...(!is_bundle && { stock: is_counted ? on_hand : 0 }),
        ...(from && {
          supplier: {
            ...{ sku: from.supplier_sku, unitCost: from.unit_cost, currency: from.currency_code },
          },
        }),
      };
    }
    return found;
  }

  /** @param db The database. @param id A product. @returns The variants that nobody weighed, in words. */
  async missing(db: Db, id: string): Promise<string[]> {
    const variants = await db
      .selectFrom("variant")
      .leftJoin("variant_weight as own", "own.variant_id", "variant.id")
      .leftJoin("variant_component as held", "held.variant_id", "variant.id")
      .select(["variant.sku", "variant.title"])
      .where("variant.product_id", "=", id)
      .where("variant.deleted_at", "is", null)
      .where("own.weight_g", "is", null)
      // A bundle weighs what its parts weigh.
      .where("held.variant_id", "is", null)
      .execute();
    if (variants.length === 0) return [];
    return [
      `variants without a weight: ${variants.map(({ sku, title }) => sku ?? title).join(", ")}`,
    ];
  }

  /** @param db The transaction. @param given What is said of the variants. */
  async #saveWeights(db: Db, given: readonly { id: string; fields: VariantInput }[]) {
    const weighed = given.filter(({ fields }) => fields.weightG !== undefined);
    const gone = weighed.flatMap(({ id, fields }) => (fields.weightG ? [] : [id]));
    const known = weighed.flatMap(({ id, fields: { weightG } }) =>
      weightG ? [{ variant_id: id, weight_g: weightG }] : [],
    );
    if (gone.length > 0) {
      await db.deleteFrom("variant_weight").where("variant_id", "=", anyOf(gone)).execute();
    }
    if (known.length === 0) return;
    await db
      .insertInto("variant_weight")
      .values(known)
      .onConflict((key) =>
        key.column("variant_id").doUpdateSet({ weight_g: sql`excluded.weight_g` }),
      )
      .execute();
  }

  /** @param db The transaction. @param given What is said of the variants. @param isImport Whether a file says it. */
  async #saveStock(
    db: Db,
    given: readonly { id: string; isBundle: boolean; fields: VariantInput }[],
    isImport: boolean,
  ): Promise<void> {
    const { stock } = this.deps;
    let wanted = given.flatMap(({ id, isBundle, fields }) => {
      // A file that says nothing of the stock does not count it.
      const on_hand = fields.stock === undefined && isImport ? null : fields.stock;
      return isBundle || on_hand === undefined ? [] : [{ variant_id: id, on_hand }];
    });
    if (wanted.length === 0) return;
    if (isImport) {
      const counted = await db
        .selectFrom("stock_level")
        .select("variant_id")
        .where("variant_id", "=", anyOf(wanted.map(({ variant_id }) => variant_id)))
        .execute();
      const ids = new Set(counted.map(({ variant_id }) => variant_id));
      // What was counted since then is right, and the file is not.
      wanted = wanted.filter(({ variant_id }) => !ids.has(variant_id));
    }
    const location_id = await stock.mainPlace(db);
    await stock.set(
      wanted.map((level) => ({ ...level, location_id })),
      db,
    );
  }
}

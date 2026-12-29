import { type StoreConfig, translationFor } from "@moduler/config";
import { type Db, json } from "../platform/database.js";
import { invalid } from "../platform/errors.js";
import { newId } from "../platform/ids.js";

/** Countries of the European Union, where the EU Regulation 2023/988 (GPSR) applies. */
const EU_COUNTRIES = new Set(
  "at be bg hr cy cz dk ee fi fr de gr hu ie it lv lt lu mt nl pl pt ro sk si es se".split(" "),
);

/** What the law asks to show about who makes a product. */
export interface SafetyInput {
  manufacturer_name: string;
  manufacturer_address: string;
  /** Two letters. */
  manufacturer_country: string;
  /** Who answers for it in the EU, when it is made elsewhere. */
  responsible_person_name?: string | null;
  responsible_person_address?: string | null;
  /** Batch, serial number or model. */
  identifier: string;
  /** By language. */
  warnings: Record<string, string>;
}

/**
 * List what is missing before a product may be sold.
 *
 * @param info What is known.
 * @param locales The languages of the store.
 * @returns The names of the fields.
 */
export function missingSafetyFields(
  info: Partial<SafetyInput> | null | undefined,
  locales: readonly string[],
): string[] {
  const value = info ?? {};
  const required: (keyof SafetyInput)[] = [
    "manufacturer_name",
    "manufacturer_address",
    "manufacturer_country",
    "identifier",
  ];
  const country = value.manufacturer_country?.toLowerCase();
  if (country && !EU_COUNTRIES.has(country)) {
    required.push("responsible_person_name", "responsible_person_address");
  }
  const isBlank = (field: unknown) => typeof field !== "string" || field.trim() === "";
  return [
    ...required.filter((field) => isBlank(value[field])),
    ...locales
      // Belgium reads the warnings in French, unless it has its own.
      .filter((locale) => isBlank(translationFor(value.warnings ?? {}, locale)))
      .map((locale) => `warnings.${locale}`),
  ];
}

/** @param info What is known. @param locales The languages of the store. @throws {StoreError} If something is missing. */
function assertComplete(
  info: Partial<SafetyInput> | null | undefined,
  locales: readonly string[],
): asserts info is SafetyInput {
  const missing = missingSafetyFields(info, locales);
  if (missing.length > 0) {
    throw invalid(`Product safety information is incomplete: ${missing.join(", ")}`);
  }
}

/**
 * Write the safety information of a product.
 *
 * @param db The transaction.
 * @param productId The product.
 * @param info The information.
 * @param operatorId Who checked it.
 * @param locales The languages of the store.
 */
export async function saveSafety(
  db: Db,
  productId: string,
  info: SafetyInput,
  operatorId: string,
  locales: readonly string[],
): Promise<void> {
  assertComplete(info, locales);
  const maker = {
    name: info.manufacturer_name.trim(),
    address: info.manufacturer_address.trim(),
    country_code: info.manufacturer_country.toLowerCase(),
    responsible_person_name: info.responsible_person_name?.trim() || null,
    responsible_person_address: info.responsible_person_address?.trim() || null,
  };
  const { id: manufacturer_id } = await db
    .insertInto("manufacturer")
    .values({ id: newId("maker"), ...maker })
    // The same one is written once. An update that changes nothing gives its row back.
    .onConflict((key) =>
      key
        .columns([
          "name",
          "address",
          "country_code",
          "responsible_person_name",
          "responsible_person_address",
        ])
        .doUpdateSet({ name: maker.name }),
    )
    .returning("id")
    .executeTakeFirstOrThrow();
  const values = {
    manufacturer_id,
    identifier: info.identifier,
    warnings: json(info.warnings),
    verified_by: operatorId,
    verified_at: new Date(),
  };
  await db
    .insertInto("product_safety")
    .values({ product_id: productId, ...values })
    .onConflict((key) => key.column("product_id").doUpdateSet(values))
    .execute();
}

/**
 * Read the safety information of products.
 *
 * @param db The database.
 * @param productId One product.
 * @returns The information with who checked it, or null.
 */
export async function readSafety(db: Db, productId: string) {
  const row = await db
    .selectFrom("product_safety as safety")
    .innerJoin("manufacturer as maker", "maker.id", "safety.manufacturer_id")
    .select([
      "maker.name as manufacturer_name",
      "maker.address as manufacturer_address",
      "maker.country_code as manufacturer_country",
      "maker.responsible_person_name",
      "maker.responsible_person_address",
      "safety.identifier",
      "safety.warnings",
      "safety.verified_by",
      "safety.verified_at",
    ])
    .where("safety.product_id", "=", productId)
    .executeTakeFirst();
  return row ?? null;
}

/**
 * Refuse to sell a product that the law, or the shipping, cannot accept.
 *
 * @param db The transaction.
 * @param product The product.
 * @param config The languages of the store.
 * @throws {StoreError} With what is missing.
 */
export async function assertPublishable(
  db: Db,
  product: { id: string; title: string },
  { locales }: Pick<StoreConfig, "locales">,
): Promise<void> {
  const variants = await db
    .selectFrom("variant")
    .select(["sku", "title", "weight_g"])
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
    .where("product_id", "=", product.id)
    .where("deleted_at", "is", null)
    .execute();
  if (variants.length === 0) {
    throw invalid(`${product.title} cannot be published: it has nothing to sell`);
  }
  // A bundle weighs what its parts weigh.
  const light = variants.filter(({ weight_g, is_bundle }) => !weight_g && !is_bundle);
  if (light.length > 0) {
    throw invalid(
      `${product.title} cannot be published. Variants without a weight: ${light
        .map(({ sku, title }) => sku ?? title)
        .join(", ")}`,
    );
  }
  assertComplete(await readSafety(db, product.id), locales);
}

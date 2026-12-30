import type { Default, DefaultJson, Json } from "../platform/database.js";

/** A product. */
export interface ProductTable {
  id: string;
  handle: string;
  /** The module that sells it, such as `physical`. It never changes. */
  kind: string;
  status: Default<"DRAFT" | "PUBLISHED">;
  vat_class: Default<"NORMAL" | "REDUCED" | "ZERO">;
  sold_recently: Default<number>;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  deleted_at: Date | null;
}

/** The words and the address of a product in a language. */
export interface ProductTextTable {
  product_id: string;
  locale: string;
  title: string | null;
  subtitle: string | null;
  description: string | null;
  attributes: DefaultJson<Record<string, unknown>>;
  path: string;
  seo_title: string | null;
  seo_description: string | null;
}

/** A picture of a product. */
export interface ProductMediaTable {
  product_id: string;
  position: number;
  media_id: string;
}

/** What a customer chooses, such as a size. */
export interface ProductOptionTable {
  id: string;
  product_id: string;
  position: number;
  title: string;
  translations: DefaultJson<Record<string, string>>;
}

/** One choice of an option. */
export interface ProductOptionValueTable {
  id: string;
  option_id: string;
  position: number;
  value: string;
  translations: DefaultJson<Record<string, string>>;
}

/** What is sold: one combination of the options. */
export interface VariantTable {
  id: string;
  product_id: string;
  position: Default<number>;
  sku: string | null;
  title: string;
  translations: DefaultJson<Record<string, string>>;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  deleted_at: Date | null;
}

/** The choices that make a variant. */
export interface VariantOptionValueTable {
  variant_id: string;
  option_id: string;
  value_id: string;
}

/** What a bundle holds. */
export interface VariantComponentTable {
  variant_id: string;
  component_id: string;
  quantity: number;
}

/** A category. */
export interface CategoryTable {
  id: string;
  handle: string;
  parent_id: string | null;
  position: Default<number>;
  is_published: Default<boolean>;
  created_at: Default<Date>;
  updated_at: Default<Date>;
  deleted_at: Date | null;
}

/** The words and the address of a category in a language. */
export interface CategoryTextTable {
  category_id: string;
  locale: string;
  name: string | null;
  description: string | null;
  path: string;
  seo_title: string | null;
  seo_description: string | null;
}

/** The products of a category. */
export interface ProductCategoryTable {
  category_id: string;
  product_id: string;
}

/** Who makes a product, as the EU Regulation 2023/988 (GPSR) asks. */
export interface ManufacturerTable {
  id: string;
  name: string;
  address: string;
  country_code: string;
  responsible_person_name: string | null;
  responsible_person_address: string | null;
}

/** The safety information of a product (GPSR). */
export interface ProductSafetyTable {
  product_id: string;
  manufacturer_id: string;
  identifier: string;
  warnings: Json<Record<string, string>>;
  verified_by: string;
  verified_at: Date;
}

/** A claim about a product, and its evidence. */
export interface ApprovedClaimTable {
  id: string;
  product_id: string;
  locale: string;
  claim_text: string;
  evidence_ref: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  created_at: Default<Date>;
}

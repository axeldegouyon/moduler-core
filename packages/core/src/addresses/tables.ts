import type { Default } from "../platform/database.js";

/** Every address that a product, a category or a page has had. */
export interface PathRecordTable {
  kind: "PRODUCT" | "CATEGORY" | "PAGE";
  locale: string;
  path: string;
  entity_id: string;
  created_at: Default<Date>;
}

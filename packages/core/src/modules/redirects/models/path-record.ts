import { model } from "@medusajs/framework/utils";

/**
 * An address that a product, a category or a page had. It leads to the current one of the same
 * record, however many times it changed, until something else takes it.
 */
export const PathRecord = model
  .define("path_record", {
    id: model.id({ prefix: "path" }).primaryKey(),
    kind: model.enum(["PRODUCT", "CATEGORY", "PAGE"]),
    entity_id: model.text(),
    locale: model.text(),
    /** The last part of the address. */
    path: model.text(),
  })
  .indexes([{ on: ["kind", "path", "locale"], unique: true }, { on: ["kind", "entity_id"] }]);

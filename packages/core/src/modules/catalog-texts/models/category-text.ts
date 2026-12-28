import { model } from "@medusajs/framework/utils";

/** What Medusa does not know of a category in one language: its address, and what search engines show. */
export const CategoryText = model
  .define("category_text", {
    id: model.id({ prefix: "pcattxt" }).primaryKey(),
    category_id: model.text(),
    locale: model.text(),
    /** The last part of its address, for example `mugs`. */
    path: model.text(),
    seo_title: model.text().nullable(),
    seo_description: model.text().nullable(),
  })
  .indexes([
    { on: ["path", "locale"], unique: true },
    { on: ["category_id", "locale"], unique: true },
  ]);

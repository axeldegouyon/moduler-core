import { model } from "@medusajs/framework/utils";

/** What Medusa does not know of a product in one language: its address, and what search engines show. */
export const ProductText = model
  .define("product_text", {
    id: model.id({ prefix: "prodtxt" }).primaryKey(),
    product_id: model.text(),
    locale: model.text(),
    /** The last part of its address, for example `amazing-mug`. */
    path: model.text(),
    seo_title: model.text().nullable(),
    seo_description: model.text().nullable(),
  })
  .indexes([
    { on: ["path", "locale"], unique: true },
    { on: ["product_id", "locale"], unique: true },
  ]);

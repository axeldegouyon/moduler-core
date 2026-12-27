import { model } from "@medusajs/framework/utils";

/** A text of the shop that an operator changed, in one language. The others are the theme's. */
export const ShopText = model
  .define("shop_text", {
    id: model.id({ prefix: "shoptxt" }).primaryKey(),
    /** The name that the theme gives it, such as `home.title`. */
    name: model.text(),
    locale: model.text(),
    /** Plain text, with `{values}`. */
    text: model.text(),
    updated_by: model.text(),
  })
  .indexes([{ on: ["name", "locale"], unique: true }]);

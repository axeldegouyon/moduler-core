import { model } from "@medusajs/framework/utils";

/** A picture that an operator chose for a place of the theme, such as `home.hero`. */
export const ShopPicture = model
  .define("shop_picture", {
    id: model.id({ prefix: "shoppic" }).primaryKey(),
    name: model.text(),
    /** A picture of the media library. */
    media_id: model.text(),
    updated_by: model.text(),
  })
  .indexes([{ on: ["name"], unique: true }, { on: ["media_id"] }]);

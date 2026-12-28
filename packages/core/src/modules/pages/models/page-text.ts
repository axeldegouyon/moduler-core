import { model } from "@medusajs/framework/utils";
import { Page } from "./page";

/** A page in one language. */
export const PageText = model
  .define("page_text", {
    id: model.id({ prefix: "pagetxt" }).primaryKey(),
    page: model.belongsTo(() => Page, { mappedBy: "texts" }),
    locale: model.text(),
    /** The last part of its address, for example `how-to-choose-a-mug`. */
    path: model.text(),
    title: model.text().searchable(),
    /** What lists say of it; search engines too, unless they have their own text. */
    description: model.text(),
    /** Markdown. */
    content: model.text(),
    seo_title: model.text().nullable(),
    seo_description: model.text().nullable(),
    /** One more each time that its title or its content changes. */
    version: model.number().default(1),
    /** When its title or its content last changed. */
    written_at: model.dateTime(),
  })
  .indexes([
    { on: ["path", "locale"], unique: true },
    { on: ["page_id", "locale"], unique: true },
  ]);

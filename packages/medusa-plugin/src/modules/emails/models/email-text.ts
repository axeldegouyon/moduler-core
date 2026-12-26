import { model } from "@medusajs/framework/utils";

/** The words of an email that an operator changed, in one language. The others keep the default ones. */
export const EmailText = model
  .define("email_text", {
    id: model.id({ prefix: "emailtxt" }).primaryKey(),
    /** The name of the email, such as `order_placed`. */
    template: model.text(),
    locale: model.text(),
    subject: model.text(),
    /** Light Markdown, with `{values}`. */
    body: model.text(),
    /** The label of the button, for an email that has one. */
    action: model.text().nullable(),
    updated_by: model.text(),
  })
  .indexes([{ on: ["template", "locale"], unique: true }]);

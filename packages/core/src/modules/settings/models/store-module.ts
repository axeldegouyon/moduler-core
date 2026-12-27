import { model } from "@medusajs/framework/utils";

/** What the operators said about a module of the store. A module without a row was never used. */
export const StoreModule = model.define("store_module", {
  /** Its family and its name, such as `email:smtp`. */
  key: model.text().primaryKey(),
  is_active: model.boolean().default(false),
  /** What the operator typed in about the account. Never a secret. */
  settings: model.json().default({}),
  /** The keys of the account, as JSON, encrypted; null while there is none. */
  secrets: model.text().nullable(),
  /** The operator who last changed it. */
  updated_by: model.text().nullable(),
});

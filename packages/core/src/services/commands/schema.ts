import { z } from "@medusajs/framework/zod";
import { STORE_FILE_TYPES } from "@moduler/config";

/** What a store can do without. */
export const FEATURES = ["reviews", "affiliates", "subscriptions", "oneClickBuy"] as const;
/** What an operator can list, besides the themes and the modules of the folders. */
export const LIST_TYPES = [...STORE_FILE_TYPES, "feature"] as const;

/** Ids, or what people type instead: a handle, an address, an email. */
const names = z.array(z.string().trim().min(1).max(320)).default([]);
const files = z.array(z.strictObject({ type: z.enum(STORE_FILE_TYPES), path: z.string().min(1) }));

/** What the commands of a store ask for, as JSON. */
export const commandSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("turn"),
    isOn: z.boolean(),
    /** The folders of modules, such as `local/modules/email-smtp`. */
    modules: names,
    /** The name of the theme to show. */
    theme: z.string().optional(),
    products: names,
    pages: names,
    features: z.array(z.enum(FEATURES)).default([]),
  }),
  z.strictObject({
    action: z.literal("remove"),
    products: names,
    categories: names,
    pages: names,
    accounts: names,
    /** Whether everything that names these people goes too, as the law lets them ask. */
    isErased: z.boolean().default(false),
  }),
  z.strictObject({ action: z.literal("list"), types: z.array(z.enum(LIST_TYPES)) }),
  z.strictObject({ action: z.literal("import"), files }),
  z.strictObject({ action: z.literal("export"), files }),
  /** Deletes the data of themes and modules that go, with their own scripts. */
  z.strictObject({ action: z.literal("remove-data"), folders: names }),
]);
export type StoreCommand = z.output<typeof commandSchema>;
export type CommandOf<Action extends StoreCommand["action"]> = Extract<
  StoreCommand,
  { action: Action }
>;

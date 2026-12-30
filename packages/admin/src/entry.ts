import type { ByLanguage, Text } from "@moduler/contracts/browser";
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";
import type { SaveProduct } from "./catalog/product-texts";
import type { Order, Product, Variant } from "./server";

/** The places of the core pages where a module can add its part, with what each one receives. */
export interface AdminSlots {
  /** The page of a customer. */
  customer: { customerId: string };
  /** The page of an order. `onDone` reads it again after a change. */
  order: { order: Order; onDone: () => void };
  /** The page of a product. */
  product: { product: Product; isEditor: boolean; save: SaveProduct };
  /** The form of a variant; none for a new one. `ModuleValue` says what to keep of it. */
  variant: { product: Product; variant?: Variant; isBundle: boolean };
}

/** The sections of the menu that the core has. */
export type MenuSectionName =
  "orders" | "products" | "customers" | "offers" | "content" | "configuration";

/** A page of a module in the menu. */
export interface ModuleMenuPage {
  /** Where it goes: a section of the core, or one that the module adds. */
  section: MenuSectionName | { label: string; icon: LucideIcon };
  /** The name of its text. */
  label: string;
  /** The page, by its name in `pages`; the first one by default. */
  page?: string;
  /** The part of the API that it reads, after the folder of the module: who may not read it does not see the page. */
  area?: string;
}

/** Loads a file whose default export is a component. */
export type Load<Props = object> = () => Promise<{ default: ComponentType<Props> }>;

/**
 * What a module adds to the admin. The admin is built on the server of the store with what is
 * installed; what belongs to a module that is turned off does not show.
 */
export interface AdminEntry {
  /**
   * Its texts, by language. `setting.<name>` names a setting or a key of its account,
   * `email.<name>` an email, and `off.title` with `off.text` is asked before it is turned off.
   */
  texts?: ByLanguage<Readonly<Record<string, Text>>>;
  menu?: readonly ModuleMenuPage[];
  /** Its pages, by their address after the folder of the module: `""` and `":id"` for example. */
  pages?: Readonly<Record<string, Load>>;
  slots?: { readonly [Name in keyof AdminSlots]?: Load<AdminSlots[Name]> };
}

/**
 * Describe what a module adds to the admin. Its `src/admin.ts` exports the result by default.
 *
 * @param entry Its texts, its pages and its parts of the core pages.
 * @returns The same description.
 */
export const defineAdmin = (entry: AdminEntry): AdminEntry => entry;

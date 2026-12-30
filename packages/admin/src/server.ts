import type { AdminAccess } from "@moduler/contracts";
import type { Features } from "@moduler/core";

/** A value as JSON carries it. */
export type Json<T> = T extends Date
  ? string
  : T extends string | number | boolean | null | undefined
    ? T
    : T extends readonly (infer Item)[]
      ? Json<Item>[]
      : T extends object
        ? { [Name in keyof T]: Json<T[Name]> }
        : T;
/** What a method of the server gives, once it has travelled. */
export type Of<Method> = Method extends (...args: never[]) => infer Result
  ? Json<Awaited<Result>>
  : never;
export type Item<Rows> = Rows extends readonly (infer One)[] ? One : never;

/*
 * The answers of the admin, from the services that write them: a field that changes there breaks
 * the types of the page that shows it.
 */
export type OrderList = Of<Features["orderDesk"]["list"]>;
export type Order = Of<Features["orderDesk"]["read"]>;
export type DisputeList = Of<Features["disputes"]["list"]>;
export type ProductList = Of<Features["products"]["list"]>;
export type Product = Of<Features["products"]["read"]>;
export type Variant = Item<Product["variants"]>;
export type Category = Item<Of<Features["categories"]["list"]>>;
/** Rows with the title of their product. */
export type Titled<Rows> = (Item<Rows> & { product_title: string })[];
export type SaleList = Of<Features["prices"]["sales"]>;
type BareSale = Of<Features["prices"]["sale"]>;
export type Sale = Omit<BareSale, "prices"> & { prices: Titled<BareSale["prices"]> };
export type CustomerList = Of<Features["customers"]["list"]>;
export type CustomerPage = Of<Features["customers"]["read"]> & {
  /** Null when the payment provider did not answer. */
  cards: { id: string; brand: string; last4: string; exp_month: number; exp_year: number }[] | null;
};
export type PageList = Of<Features["pages"]["list"]> & {
  missing: Of<Features["pages"]["missing"]>;
};
export type SavedPage = Of<Features["pages"]["read"]>;
export type MediaList = Of<Features["media"]["list"]> & { locales: string[] };
export type Media = Item<MediaList["media"]>;
export type Pictures = Of<Features["media"]["pictures"]>;
export type ShopForm = Of<Features["shopTexts"]["read"]>;
export type EmailRow = Item<Of<Features["emailDesk"]["list"]>>;
export type EmailForm = Of<Features["emailDesk"]["read"]>;
export type Operator = Item<Of<Features["operators"]["list"]>>;
export type ChangeLog = Of<Features["logs"]["findChanges"]>;
export type SignInLog = Of<Features["logs"]["findSignIns"]>;
export type Endpoint = Item<Of<Features["webhookEndpoints"]["list"]>>;
export type Delivery = Item<Of<Features["deliveries"]["list"]>>;
export type Setting = Item<Of<Features["settings"]["list"]>>;
export type SetupForm = Of<Features["setup"]["read"]>;
export type Theme = Item<Of<Features["setup"]["listThemes"]>>;
export type StoreModule = Item<Of<Features["modules"]["list"]>>;
export type PackagesState = Of<Features["packages"]["view"]>;
export type Notice = Item<Of<Features["alerts"]["list"]>>;

/** An invoice or a credit note, in a list. */
export interface InvoiceRow {
  id: string;
  type: "INVOICE" | "CREDIT_NOTE";
  number: string;
  issued_on: string;
  order_id: string;
  order_number: number;
  buyer: string;
  country_code: string;
  currency_code: string;
  total: number;
  reason: string;
}

/** What every page may need to know of the store. */
export interface Store {
  name: string;
  time_zone: string;
  default_locale: string;
  locales: string[];
  /** With the languages that visitors do not see yet. */
  edited_locales: string[];
  currencies: string[];
  /** Those that the prices of the products are typed in: only the main one when it gives the others. */
  price_currencies: string[];
  regions: { id: string; name: string; currency: string; countries: string[] }[];
  /** The folders of the feature modules that are turned on. */
  features: string[];
  /** The kinds of products that it sells, by the name of their module. */
  product_kinds: { name: string; title: string }[];
  store_url: string;
  /** Whether nobody can order for now, as in a new store. */
  is_checkout_disabled: boolean;
}

/** Who is signed in. */
export interface Me {
  operator: { id: string; email: string; name: string; role: "OWNER" | "MANAGER" | "SUPPORT" };
  has_second_factor: boolean;
  /** Who may use the parts of the feature modules, by the beginning of their address. */
  access: Record<string, AdminAccess>;
  store: { name: string; default_locale: string };
}

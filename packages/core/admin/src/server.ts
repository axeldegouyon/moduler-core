import type { Features } from "../../src/features.js";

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
type Of<Method> = Method extends (...args: never[]) => infer Result ? Json<Awaited<Result>> : never;
type Item<Rows> = Rows extends readonly (infer One)[] ? One : never;

/*
 * The answers of the admin, from the services that write them: a field that changes there breaks
 * the types of the page that shows it.
 */
export type OrderList = Of<Features["orderDesk"]["list"]>;
export type Order = Of<Features["orderDesk"]["read"]>;
export type SupplierOrderList = Of<Features["orderDesk"]["atSupplier"]> & { is_external: boolean };
export type SupplierOrder = Item<Order["supplier_orders"]>;
export type DisputeList = Of<Features["disputes"]["list"]>;
export type ProductList = Of<Features["products"]["list"]>;
export type Product = Of<Features["products"]["read"]>;
export type Variant = Item<Product["variants"]>;
export type Category = Item<Of<Features["categories"]["list"]>>;
/** Rows with the title of their product. */
type Titled<Rows> = (Item<Rows> & { product_title: string })[];
export type StockList = {
  levels: Titled<Of<Features["stock"]["list"]>["levels"]>;
  count: number;
};
export type SaleList = Of<Features["prices"]["sales"]>;
type BareSale = Of<Features["prices"]["sale"]>;
export type Sale = Omit<BareSale, "prices"> & { prices: Titled<BareSale["prices"]> };
export type PromotionList = Of<Features["promotions"]["list"]>;
type BarePromotion = Of<Features["promotions"]["read"]>;
export type Promotion = Omit<BarePromotion, "products"> & {
  products: Titled<BarePromotion["products"]>;
};
export type CodeList = Of<Features["promotions"]["codes"]>;
export type CustomerList = Of<Features["customers"]["list"]>;
export type SubscriptionList = Of<Features["subscriptions"]["search"]>;
export type Subscription = Item<SubscriptionList["subscriptions"]>;
export type CustomerPage = Of<Features["customers"]["read"]> & {
  /** Null when the payment provider did not answer. */
  cards: { id: string; brand: string; last4: string; exp_month: number; exp_year: number }[] | null;
  subscriptions: Subscription[];
};
export type ReviewList = {
  reviews: Titled<Of<Features["reviews"]["list"]>["reviews"]>;
  count: number;
};
export type Affiliate = Item<Of<Features["affiliates"]["list"]>>;
export type Commission = Item<Of<Features["commissions"]["list"]>>;
export type Payout = Item<Of<Features["payouts"]["list"]>>;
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
export type Suppliers = Of<Features["supplierDesk"]["list"]>;
export type SupplierPage = Of<Features["supplierDesk"]["read"]>;
export type SupplierRates = Of<Features["supplierDesk"]["rates"]>;
export type Notice = Item<Of<Features["alerts"]["list"]>>;
export type VariantMargin = Item<Of<Features["reports"]["variants"]>>;
export type DayResult = Item<Of<Features["reports"]["days"]>>;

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
  regions: { id: string; name: string; currency: string; countries: string[] }[];
  flags: { reviews: boolean; affiliates: boolean; subscriptions: boolean; oneClickBuy: boolean };
  store_url: string;
}

/** Who is signed in. */
export interface Me {
  operator: { id: string; email: string; name: string; role: "OWNER" | "MANAGER" | "SUPPORT" };
  has_second_factor: boolean;
  store: { name: string; default_locale: string };
}

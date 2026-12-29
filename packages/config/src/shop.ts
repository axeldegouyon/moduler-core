/** What the store answers to its storefront. The core and the storefront share it, so neither can drift. */

export interface ProductPrice {
  /** What one unit costs, VAT included. */
  amount: number;
  currency: string;
  /** The price before the sale, when there is one. */
  compareAt: number | null;
  /** The lowest price of the 30 days before the sale, which EU law asks to show. */
  lowestPrior: number | null;
}

/** What search engines show, when it is not the title and the text of the page. */
export interface Seo {
  title: string | null;
  description: string | null;
}

export interface CategoryLink {
  id: string;
  /** Its name in the files of the store and in the texts of the pages. */
  handle: string;
  name: string;
  /** The last part of its address in the language of the page: `/categories/<path>`. */
  path: string;
}

export interface Category extends CategoryLink {
  /** The last part of its address in each language. */
  paths: Readonly<Record<string, string>>;
  description: string;
  parent: CategoryLink | null;
  children: CategoryLink[];
}

/** A category with what only its own page needs. */
export interface CategoryDetails extends Category {
  seo: Seo | null;
}

/** A product in a list. */
export interface ProductSummary {
  id: string;
  /** Its name in the files of the store. */
  handle: string;
  /** The last part of its address in the language of the page: `/products/<path>`. */
  path: string;
  title: string;
  subtitle: string;
  image: string | null;
  /** The cheapest variant's price; null when nothing is priced in this region. */
  price: ProductPrice | null;
  hasSeveralPrices: boolean;
  inStock: boolean;
}

export interface Variant {
  id: string;
  sku: string | null;
  title: string;
  /** Option title to value. */
  options: Record<string, string>;
  price: ProductPrice | null;
  inStock: boolean;
  tiers: { from: number; amount: number }[];
  components: { product_id: string; title: string; quantity: number }[];
}

export interface Review {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  display_name: string;
  locale: string;
  created_at: string;
  photos: string[];
}

export interface ReviewPage {
  reviews: Review[];
  count: number;
  average: number | null;
}

export interface ProductSafety {
  manufacturer_name: string;
  manufacturer_address: string;
  responsible_person_name: string | null;
  responsible_person_address: string | null;
  identifier: string;
  warnings: string | null;
}

export interface Product extends ProductSummary {
  /** The last part of its address in each language. */
  paths: Readonly<Record<string, string>>;
  description: string;
  images: string[];
  categories: CategoryLink[];
  /** The options of the product, with every value a variant uses. */
  options: { title: string; values: string[] }[];
  variants: Variant[];
  attributes: Record<string, unknown>;
  /** The days between two deliveries that it offers; empty when it has no subscription. */
  subscriptionIntervals: number[];
  safety: ProductSafety | null;
  claims: string[];
  rating: { count: number; average: number | null };
  seo: Seo | null;
}

export interface Address {
  first_name: string;
  last_name: string;
  address_1: string;
  address_2?: string;
  postal_code: string;
  city: string;
  country_code: string;
  phone?: string;
}

export interface SavedAddress extends Address {
  id: string;
  is_default_shipping: boolean;
}

export interface CartItem {
  id: string;
  variant_id: string;
  product_id: string;
  /** The last part of the address of the product. */
  product_path: string;
  title: string;
  variant_title: string;
  image: string | null;
  quantity: number;
  unit_price: number;
  total: number;
  /** Set on a subscription. */
  interval_days: number | null;
}

/** Why a code does not apply. */
export type CodeRefusal =
  | "UNKNOWN"
  | "NOT_STARTED"
  | "EXPIRED"
  | "USED_UP"
  | "OTHER_EMAIL"
  | "ONE_CODE_PER_ORDER"
  | "NOT_APPLICABLE";

export interface Cart {
  id: string;
  /** The language of the pages that showed it last: it gives the region and the prices. */
  locale: string;
  currency: string;
  countries: string[];
  email: string | null;
  address: Partial<Address> | null;
  items: CartItem[];
  /** The code that lowers its price. */
  code: string | null;
  /** Why the code that was typed earlier does not lower it any more. */
  code_refusal: CodeRefusal | null;
  /** After the discounts, as every amount but `discount_total`. */
  item_total: number;
  discount_total: number;
  shipping_total: number;
  tax_total: number;
  total: number;
  shipping_option_id: string | null;
  /** What is missing for free delivery; null when the store has no threshold. */
  free_shipping_missing: number | null;
}

/** A way to ship, with its price and its dates. */
export interface DeliveryMethod {
  code: string;
  name: string;
  price: number;
  currency_code: string;
  from: string;
  to: string;
}

/** A way to ship a cart. */
export interface ShippingOption extends DeliveryMethod {
  id: string;
}

/** What the visitor does next to pay. */
export type NextStep =
  /** Fill in the form of the module, with what it needs, such as a secret of the payment. */
  | { kind: "form"; data: Record<string, unknown> }
  /** Go to a page of the provider. */
  | { kind: "page"; url: string };

/** A payment that was opened. */
export interface OpenedPayment {
  provider: string;
  amount: number;
  currency: string;
  /** Null when nothing is left to do: the order can be placed. */
  next: NextStep | null;
}

/** What became of the checkout: an order, or why there is none yet. */
export type CheckoutResult =
  | { status: "PLACED"; order: PlacedOrder }
  /** The bank still examines the payment. The order is placed as soon as it accepts. */
  | { status: "PENDING" }
  /** Nothing was paid: the visitor may try again. The code is the one of the bank, if there is one. */
  | { status: "UNPAID"; refusal: string | null };

export interface PlacedOrder {
  id: string;
  order_number: number;
  total: number;
  currency_code: string;
  items: { product_id: string; quantity: number }[];
  event_id: string | null;
  status_url: string;
}

export interface OrderStatus {
  order_number: number;
  placed_at: string;
  first_name: string;
  city: string;
  stage: string | null;
  steps: { stage: "RECEIVED" | "PREPARING" | "SHIPPED" | "DELIVERED"; reached_at: string | null }[];
  estimated_from: string | null;
  estimated_to: string | null;
  planned_delivery_at: string | null;
  trackings: { carrier: string; number: string; url: string | null }[];
  items: { id: string; title: string; quantity: number; product_id: string }[];
  withdrawal: { open: boolean; token: string };
  /** The invoice and the credit notes, for someone who came from the link of an email. */
  documents?: OrderDocument[];
}

export interface OrderDocument {
  number: string;
  type: "INVOICE" | "CREDIT_NOTE";
  issued_on: string;
}

export interface WithdrawalForm {
  order_number: number;
  open: boolean;
  items: { id: string; title: string; quantity: number }[];
  token: string;
}

export interface SavedCard {
  id: string;
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
}

export interface Subscription {
  id: string;
  status: "ACTIVE" | "PAUSED" | "CANCELLED";
  title: string;
  variant_id: string;
  quantity: number;
  interval_days: number;
  /** The intervals the store offers for this product now. */
  intervals_days: number[];
  next_renewal_on: string | null;
  /** The store no longer offers it: it ends after the next delivery. */
  is_last_delivery: boolean;
  amount: number;
  currency_code: string;
  shipping_address_id: string;
  card_id: string;
}

export interface AccountOrder {
  id: string;
  number: number;
  created_at: string;
  is_cancelled: boolean;
  total: number;
  currency: string;
  items: { title: string; quantity: number; variant_id: string | null }[];
}

export interface Account {
  email: string;
  first_name: string | null;
  last_name: string | null;
  orders: AccountOrder[];
  addresses: SavedAddress[];
  cards: SavedCard[];
  subscriptions: Subscription[];
}

export interface OneClickSummary {
  cart: {
    id: string;
    currency_code: string;
    item_total: number;
    discount_total: number;
    shipping_total: number;
    tax_total: number;
    total: number;
    items: { title: string; variant_title: string; quantity: number; total: number }[];
    shipping_method: string;
    address: {
      name: string;
      address_1: string;
      postal_code: string;
      city: string;
      country: string;
    };
  };
  cards: SavedCard[];
}

/** A card payment that worked, or that the bank wants confirmed. */
export type CardPayment =
  | { status: "PAID"; order: PlacedOrder }
  | {
      status: "CONFIRMATION_REQUIRED";
      /** The payment module that asks the customer. */
      provider: string;
      data: Record<string, unknown>;
    };

export interface AffiliateAccount {
  name: string;
  status: string;
  commission_rate: number;
  link: string;
  codes: string[];
  payout_method: {
    /** What the store can pay with; some ask for the email to pay. */
    available: { name: string; title: string; asks_email: boolean }[];
    /** The name for people of the one the affiliate chose. */
    provider: string | null;
    ready: boolean;
    account: string | null;
  };
  totals: { currency_code: string; status: string; amount: number }[];
  commissions: { date: string; amount: number; currency_code: string; status: string }[];
  payouts: {
    date: string;
    amount: number;
    currency_code: string;
    status: string;
    paid_at: string | null;
  }[];
}

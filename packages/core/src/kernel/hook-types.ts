import type { ModuleFamily, PayoutWebhook } from "@moduler/contracts";
import type { Choices, CodeRefusal } from "@moduler/contracts/shop";
import type { CartRecord, PricedCart } from "../cart/index.js";
import type { WholeOrder } from "../orders/index.js";
import type { PaymentRecord } from "../payments/index.js";
import type { OwnDb } from "./own-tables.js";

/** Someone who asked for a copy of their data, or to be forgotten. */
export interface Person {
  email: string;
  customerIds: readonly string[];
  /** Their orders, also those made without an account. */
  orderIds: readonly string[];
  /** The pseudonyms that their events have. */
  subjectIds: readonly string[];
}

/** What a module adds to a product that visitors read. */
export interface ProductAddition {
  /** What customers think of it. The search engines receive it too. */
  rating?: { count: number; average: number | null };
  /** What the pages of the module show. Everyone can read it. */
  extra?: Record<string, unknown>;
}

/** What a module keeps about a product, as its form in the admin and the files hold it. */
export interface ProductFields {
  product?: Record<string, unknown>;
  /** By variant. */
  variants?: Readonly<Record<string, Record<string, unknown>>>;
}

/** A product that was just written, with what was said of it for the modules. */
export interface SavedProduct {
  id: string;
  /** The name of the module that sells it. */
  kind: string;
  /** Whether it comes from a file: what an operator counted since then is right, not the file. */
  isImport: boolean;
  /** What each module was given, by its name. A module that is not there keeps what it has. */
  modules: Readonly<Record<string, unknown>>;
  variants: readonly {
    id: string;
    /** Whether it holds other variants. */
    isBundle: boolean;
    modules: Readonly<Record<string, unknown>>;
  }[];
}

/** What a cart is about to cost, before any discount. */
export interface DiscountRequest {
  /** The code of the cart, in capitals. */
  code: string | null;
  /** Who buys. Before the checkout nobody knows it yet: the cart is priced again with the order. */
  email: string | null;
  currency: string;
  now: Date;
  subtotal: number;
  lines: readonly { id: string; product_id: string; quantity: number; total: number }[];
}

/** What a module takes off a cart. The core rounds it and shares it between the lines. */
export interface CartOffer {
  /** Its id for the module, which reads it again on the order. */
  id: string;
  /** What the customer reads. */
  name: string;
  kind: "PERCENT" | "FIXED";
  value: number;
  appliesTo: "ITEMS" | "SHIPPING";
  /** Whether it needs the code of the cart. The offers with a code come last. */
  isCoded: boolean;
  /** The lines that it concerns; all of them by default. */
  lineIds?: readonly string[];
}

/** An order that was just placed, with what it came from. */
export interface Placement {
  cart: CartRecord;
  order: WholeOrder;
  /** Null when there was nothing to pay. */
  payment: PaymentRecord | null;
  priced: PricedCart;
}

/**
 * The moments of the store at which a module can act. Each hook receives the transaction of what
 * happens: it reads and writes the database, and never calls another server. What takes time is a
 * job, sent in the same transaction. Lists come whole, so that one query answers for all.
 */
export interface StoreHooks<Own extends object = object> {
  /** A visitor reads the page of products. @returns What the module adds to them, by product. */
  "products.shown": (
    db: OwnDb<Own>,
    input: { ids: readonly string[]; locale: string },
  ) => Promise<ReadonlyMap<string, ProductAddition>>;
  /** An operator or a file reads products. @returns What the module keeps about them, by product. */
  "products.read": (
    db: OwnDb<Own>,
    input: { ids: readonly string[] },
  ) => Promise<ReadonlyMap<string, ProductFields>>;
  /** A product was written. @throws {StoreError} If what is said for the module cannot be. */
  "product.saved": (db: OwnDb<Own>, product: SavedProduct) => Promise<void>;
  /** An operator hides or deletes a product. @returns What follows for the module, in English. */
  "product.withdrawing": (db: OwnDb<Own>, input: { id: string }) => Promise<string | undefined>;

  /**
   * A customer adds something to a cart.
   *
   * @returns What they chose for this module, checked; nothing when it does not concern it. The
   *   core refuses a choice that its module does not answer.
   * @throws {StoreError} If it cannot be bought like this.
   */
  "cart.adding": (
    db: OwnDb<Own>,
    input: {
      variant_id: string;
      quantity: number;
      /** What they chose, by module. */
      choices: Choices;
      /** Null when nobody is signed in. */
      customer_id: string | null;
    },
  ) => Promise<Record<string, unknown> | undefined>;
  /** A cart is priced. @returns The price of one unit, for the lines that the module prices. */
  "cart.prices": (
    db: OwnDb<Own>,
    input: {
      currency: string;
      now: Date;
      /** `unit_price` is the one of the catalog; null when it has none in this currency. */
      lines: readonly {
        id: string;
        variant_id: string;
        quantity: number;
        unit_price: number | null;
        choices: Choices;
      }[];
    },
  ) => Promise<ReadonlyMap<string, number>>;
  /**
   * A cart is priced.
   *
   * @returns What the module takes off it. `refusal` is why the code of the cart does not apply, or
   *   null when it does; it is left out when the module does not know the code.
   */
  "cart.discounts": (
    db: OwnDb<Own>,
    input: DiscountRequest,
  ) => Promise<{ offers: readonly CartOffer[]; refusal?: CodeRefusal | null }>;

  /**
   * A cart is about to be paid, then to become an order.
   *
   * @returns Whether its card must be saved for later charges.
   * @throws {StoreError} If it cannot.
   */
  "order.checking": (
    db: OwnDb<Own>,
    input: { cart: CartRecord; priced: PricedCart },
  ) => Promise<{ savesCard?: boolean } | undefined>;
  /** An order is placed. @throws {StoreError} If it cannot be: the money then goes back. */
  "order.placed": (db: OwnDb<Own>, placement: Placement) => Promise<void>;
  /** An order is cancelled. Its lines still have what was bought. */
  "order.cancelled": (db: OwnDb<Own>, input: { order: WholeOrder }) => Promise<void>;
  /**
   * An order is worth less: a refund, a lost dispute or a cancellation, which `cause` names. The
   * amounts are without the VAT and the shipping.
   */
  "order.value_lost": (
    db: OwnDb<Own>,
    input: { order: WholeOrder; cause: string; lost: number; remaining: number },
  ) => Promise<void>;
  /** An order has reached its customer, who can withdraw until `withdrawalEnds`. */
  "order.delivered": (
    db: OwnDb<Own>,
    input: { order: WholeOrder; at: Date; withdrawalEnds: Date },
  ) => Promise<void>;
  /** A dispute was opened on an order, or the last one was closed. */
  "order.disputed": (db: OwnDb<Own>, input: { orderId: string; isOpen: boolean }) => Promise<void>;

  /** Someone must not be charged any more: they leave, or ask to be forgotten. */
  "customer.leaving": (db: OwnDb<Own>, input: { customerId: string }) => Promise<void>;
  /** A customer takes an address out of their book. @throws {StoreError} If the module needs it. */
  "address.removing": (
    db: OwnDb<Own>,
    input: { customerId: string; addressId: string },
  ) => Promise<void>;
  /** An operator turns a service module off. @returns Why it is still needed, in English. */
  "module.stopping": (
    db: OwnDb<Own>,
    input: { family: ModuleFamily; name: string },
  ) => Promise<string | undefined>;
  /** An operator looks at the payments. @returns How many charges are planned, by payment. */
  "payments.planned": (
    db: OwnDb<Own>,
    input: Record<string, never>,
  ) => Promise<ReadonlyMap<string, number>>;

  /**
   * A module asks what the products cost to the store, in a currency and without VAT.
   *
   * @returns What one unit costs to buy, and on average to deliver to these countries, by variant.
   *   One whose cost nobody said is left out.
   */
  "products.costs": (
    db: OwnDb<Own>,
    input: { currency: string; countries: readonly string[] },
  ) => Promise<ReadonlyMap<string, { unit: number; delivery: number }>>;
  /** A module asks what the orders of some days cost to buy. @returns The amounts, by day. */
  "days.costs": (
    db: OwnDb<Own>,
    input: { start: Date; end: Date; timeZone: string; currency: string },
  ) => Promise<ReadonlyMap<string, number>>;
  /** What products cost has changed. */
  "costs.changed": (db: OwnDb<Own>, input: { variantIds: readonly string[] }) => Promise<void>;

  /** A payment tells where a payout is, or whether an account can receive one. It comes once. */
  "payout.reported": (
    db: OwnDb<Own>,
    input: { provider: string; webhook: PayoutWebhook },
  ) => Promise<void>;

  /**
   * The store is about to write to someone who agreed to receive offers.
   *
   * @returns What the event says besides, such as a code.
   */
  "marketing.offer": (
    db: OwnDb<Own>,
    input: { event: "cart.abandoned" | "customer.inactive"; email: string; reason: string },
  ) => Promise<Record<string, unknown> | undefined>;
  /**
   * An event leaves for a marketing tool. A link that opens something without a password is made
   * here, and is kept nowhere.
   *
   * @returns What the email needs besides the properties of the event.
   */
  "marketing.event": (
    db: OwnDb<Own>,
    input: { name: string; properties: Record<string, unknown>; locale: string },
  ) => Promise<Record<string, unknown> | undefined>;

  /** Old orders are about to be deleted, with all that names them. */
  "orders.deleting": (db: OwnDb<Own>, input: { ids: readonly string[] }) => Promise<void>;
  /** Customers without an order are about to be deleted. @returns Those that the module needs. */
  "customers.deleting": (
    db: OwnDb<Own>,
    input: { ids: readonly string[] },
  ) => Promise<readonly string[]>;
  /** Someone asks for a copy of their data. @returns What the module knows, by name. */
  "person.export": (db: OwnDb<Own>, person: Person) => Promise<Record<string, unknown>>;
  /** Someone asks to be forgotten. It can run again: a service that did not answer is asked twice. */
  "person.erase": (db: OwnDb<Own>, person: Person) => Promise<void>;
  /** The night, when the store deletes what it no longer needs. */
  "data.purge": (db: OwnDb<Own>, input: { now: Date }) => Promise<void>;
}

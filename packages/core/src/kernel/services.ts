import type { StoreConfig } from "@moduler/contracts";
import type { Kysely } from "kysely";
import type { Alerts } from "../alerts/index.js";
import type { AccountCarts, Carts } from "../cart/index.js";
import type { Products } from "../catalog/index.js";
import type { Checkout } from "../checkout/index.js";
import type { Customers } from "../customers/index.js";
import type { Emails } from "../emails/index.js";
import type { Events } from "../events/index.js";
import type { Connectors } from "../modules/index.js";
import type { Fulfilments, OrderChanges, Orders } from "../orders/index.js";
import type { PaymentAdapters, Payments, SavedCards } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import type { FileStore } from "../platform/files.js";
import type { SignedLinks } from "../platform/links.js";
import type { JsonLogger } from "../platform/logger.js";
import type { Queue } from "../platform/queue.js";
import type { Sessions } from "../platform/sessions.js";
import type { Consents } from "../privacy/index.js";
import type { Tables } from "../tables.js";
import type { Hooks } from "./hooks.js";

/**
 * What the core offers to the modules. It is a promise: a module relies on nothing else, so what
 * is not here can change without them.
 */
export interface CoreServices {
  db: Kysely<Tables>;
  changes: Pick<Changes, "run">;
  queue: Pick<Queue, "send" | "sendAll">;
  logger: JsonLogger;
  files: FileStore;
  /** The store, with its settings of now. */
  config: StoreConfig;
  links: SignedLinks;
  events: Pick<Events, "publish">;
  emails: Pick<Emails, "send">;
  alerts: Pick<Alerts, "raise" | "of">;
  sessions: Pick<Sessions, "read">;
  consents: Pick<Consents, "allows">;
  products: Pick<Products, "titled">;
  customers: Pick<Customers, "address" | "keepAddress" | "ownerOf">;
  carts: Pick<Carts, "choose" | "setDetails">;
  /** The carts that a module makes for a customer who has an account. */
  accountCarts: Pick<AccountCarts, "build" | "price" | "regionFor">;
  cards: Pick<SavedCards, "get" | "usable">;
  payments: Pick<Payments, "ofCart">;
  adapters: Pick<PaymentAdapters, "find" | "list">;
  checkout: Pick<Checkout, "payWithCard">;
  orders: Pick<Orders, "delivered" | "read" | "lock">;
  /** Where the orders are: a module that sells a kind of product moves its part forward. */
  fulfilments: Pick<Fulfilments, "reach" | "of">;
  /** What comes back from an order, and the money that follows. */
  orderChanges: Pick<OrderChanges, "propose" | "confirm" | "drop">;
  /** Asks the other modules, such as what the products cost. Nobody may answer. */
  hooks: Pick<Hooks, "call">;
  /** The service modules that a feature uses with accounts of its own, such as suppliers. */
  connectors: Connectors;
}

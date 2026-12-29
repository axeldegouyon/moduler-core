import type { StoreConfig } from "@moduler/config";
import type { CardPayment, CheckoutResult, OpenedPayment, PlacedOrder } from "@moduler/config/shop";
import type { Commissions } from "../affiliates/index.js";
import type { CartRecord, Carts, PricedCart } from "../cart/index.js";
import { partsOf } from "../catalog/index.js";
import type { Customers } from "../customers/index.js";
import type { Events } from "../events/index.js";
import {
  netTotalOf,
  type Orders,
  placedEventId,
  settleOrder,
  stockOf,
  type WholeOrder,
} from "../orders/index.js";
import {
  CardRefusedError,
  type CustomerCard,
  type PaymentAdapters,
  type PaymentRecord,
  type Payments,
} from "../payments/index.js";
import type { Address } from "../platform/address.js";
import type { Changes } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import { conflict, notAllowed, StoreError } from "../platform/errors.js";
import { defineJob, type Queue } from "../platform/queue.js";
import { stableUuid, subjectOf } from "../platform/subject.js";
import type { Promotions } from "../promotions/index.js";
import { readStock, type Stock } from "../stock/index.js";
import type { SupplierOrders } from "../supply/index.js";

/** Looks at a payment that changed, and places its order once it is accepted. */
export const followPayment = defineJob<{ id: string }>("follow-payment");

/** An order that was just placed, with what it came from. */
export interface Placement {
  cart: CartRecord;
  order: WholeOrder;
  payment: PaymentRecord | null;
}

/** How a customer wants to pay. */
export interface PaymentChoice {
  provider: string;
  savesCard?: boolean;
  /** The total that the page shows. The customer never pays another one. */
  total?: number;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send" | "sendAll">;
  carts: Carts;
  customers: Pick<Customers, "ensure">;
  adapters: Pick<PaymentAdapters, "isOn" | "get">;
  payments: Payments;
  orders: Orders;
  supplierOrders: Pick<SupplierOrders, "prepare">;
  promotions: Pick<Promotions, "use">;
  commissions: Pick<Commissions, "rateFor" | "credit">;
  stock: Pick<Stock, "reserve">;
  events: Pick<Events, "publish">;
  /** What the subscriptions keep of an order, in the same transaction. */
  onPlaced: (db: Db, placement: Placement) => Promise<void>;
  logger: { warn(message: string): void };
  config: Pick<StoreConfig, "flags">;
}

/** Makes an order of a cart: once, at the price that the customer paid, or not at all. */
export class Checkout {
  /** @param deps The carts, the payments and the orders. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Open the payment of a cart.
   *
   * @param cartId The cart.
   * @param choice How the customer pays.
   * @returns What the page shows next.
   * @throws {StoreError} If the cart cannot become an order, or if its total changed.
   */
  async pay(cartId: string, choice: PaymentChoice): Promise<OpenedPayment> {
    const { db, carts, adapters, payments } = this.deps;
    const { provider, savesCard = false } = choice;
    const { cart, lines } = await carts.open(db, cartId);
    const priced = await carts.price(cart, lines);
    const { email, address } = await this.#assertReady(db, cart, priced);
    if (choice.total !== undefined && choice.total !== priced.total) {
      throw conflict("The total of the cart has changed");
    }
    if (priced.total === 0) throw notAllowed("There is nothing to pay");
    if (!adapters.isOn(provider)) throw notAllowed("This payment is not offered");
    const renews = priced.lines.some(({ interval_days }) => interval_days !== null);
    if (renews && !savesCard) {
      throw notAllowed("A subscription is paid with a card saved for later charges");
    }
    const { next } = await payments.open({
      ...{ cartId, provider, savesCard, amount: priced.total },
      currencyCode: priced.currency_code,
      buyer: {
        ...{ customerId: cart.customer_id, email, locale: cart.locale },
        name: `${address.first_name} ${address.last_name}`,
      },
    });
    return { provider, amount: priced.total, currency: priced.currency_code, next };
  }

  /**
   * Pay a cart with a card that the customer saved, and place its order.
   *
   * @param cartId The cart.
   * @param card The card.
   * @param isCustomerAway Whether nobody can confirm the payment at this moment.
   * @returns The order, or what the customer confirms first.
   * @throws {CardRefusedError} If the bank refuses.
   */
  async payWithCard(
    cartId: string,
    card: CustomerCard,
    isCustomerAway: boolean,
  ): Promise<CardPayment> {
    const known = await this.order(cartId);
    if (known) return { status: "PAID", order: known };
    const { db, carts, payments } = this.deps;
    const { cart, lines } = await carts.open(db, cartId);
    const priced = await carts.price(cart, lines);
    // The customer agreed to all of it, on a page that is not read again.
    if (priced.lines.length < lines.length) throw conflict("A product is not sold any more");
    const { email, address } = await this.#assertReady(db, cart, priced);
    if (priced.total === 0) return { status: "PAID", order: await this.#place(cartId, null) };
    const { payment, next } = await payments.open({
      ...{ cartId, provider: card.provider, amount: priced.total },
      currencyCode: priced.currency_code,
      card: { id: card.id, isCustomerAway },
      buyer: {
        ...{ customerId: cart.customer_id, email, locale: cart.locale },
        name: `${address.first_name} ${address.last_name}`,
      },
    });
    if (payment.status === "HELD" || payment.status === "PAID") {
      return { status: "PAID", order: await this.#place(cartId, payment) };
    }
    if (payment.status === "WAITING" && !payment.refusal && next?.kind === "form") {
      return { status: "CONFIRMATION_REQUIRED", provider: card.provider, data: next.data };
    }
    throw new CardRefusedError(payment.refusal ?? "not_authorized");
  }

  /**
   * Place the order of a cart whose customer has paid. It can be asked any number of times.
   *
   * @param cartId The cart.
   * @returns The order, or where the payment is.
   * @throws {StoreError} If the cart cannot be an order any more. Its money then goes back.
   */
  async complete(cartId: string): Promise<CheckoutResult> {
    const known = await this.order(cartId);
    if (known) return { status: "PLACED", order: known };
    const { payments } = this.deps;
    let payment = await payments.ofCart(cartId);
    if (payment?.status === "WAITING" || payment?.status === "PENDING") {
      payment = (await payments.refresh(payment.id)).payment;
    }
    if (payment?.status === "PENDING") return { status: "PENDING" };
    if (payment && payment.status !== "HELD" && payment.status !== "PAID") {
      if ((await this.#totalOf(cartId)) > 0) return { status: "UNPAID", refusal: payment.refusal };
      // A code made the cart free after its payment was opened.
      await payments.drop([payment.id]);
      payment = null;
    }
    return { status: "PLACED", order: await this.#place(cartId, payment) };
  }

  /** @param cartId A cart. @returns What it costs now. */
  async #totalOf(cartId: string): Promise<number> {
    const { db, carts } = this.deps;
    const { cart, lines } = await carts.open(db, cartId);
    return (await carts.price(cart, lines)).total;
  }

  /** @param cartId A cart. @returns Its order; null when it is not one yet. */
  async order(cartId: string): Promise<PlacedOrder | null> {
    const { db, orders } = this.deps;
    const cart = await db
      .selectFrom("cart")
      .select("order_id")
      .where("id", "=", cartId)
      .executeTakeFirst();
    return cart?.order_id ? orders.thank(await orders.read(cart.order_id), cartId) : null;
  }

  /**
   * Look at a payment again: a provider said that it changed, or nobody came back.
   *
   * @param id The payment.
   */
  async follow(id: string): Promise<void> {
    const { db, queue, payments, logger } = this.deps;
    const known = await payments.get(id);
    if (known.order_id) {
      await queue.send(db, settleOrder, { id: known.order_id });
      return;
    }
    // Reading a payment that was given up could hold money again, for an order that will not exist.
    if (known.status === "CANCELLED" || known.status === "REFUSED") return;
    const { payment } = await payments.refresh(id);
    // The customer changed their cart, then paid the first payment in another tab.
    if (!payment.cart_id || payments.isAbandoned(payment)) {
      await payments.drop([id]);
      return;
    }
    if (payment.status !== "HELD" && payment.status !== "PAID") return;
    try {
      await this.#place(payment.cart_id, payment);
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      logger.warn(`The payment ${id} goes back to its customer: ${error.message}`);
    }
  }

  /** Look at the payments that nobody follows. */
  async followAll(): Promise<void> {
    const { db, queue, payments } = this.deps;
    const ids = await payments.forgotten();
    await queue.sendAll(
      db,
      followPayment,
      ids.map((id) => ({ id })),
    );
  }

  /**
   * Place an order: everything, or nothing.
   *
   * @param cartId The cart.
   * @param payment The payment, held or paid; null when there is nothing to pay.
   * @returns The order.
   */
  async #place(cartId: string, payment: PaymentRecord | null): Promise<PlacedOrder> {
    const { changes, orders, payments } = this.deps;
    try {
      const order = await changes.run((db) => this.#write(db, cartId, payment));
      return orders.thank(order, cartId);
    } catch (error) {
      // A lost connection says nothing of the cart: the payment is followed until its order exists.
      if (!(error instanceof StoreError)) throw error;
      const known = await this.order(cartId);
      if (known) return known;
      if (payment) await payments.drop([payment.id]);
      throw error;
    }
  }

  /**
   * Write an order down, with all that it changes. The stock is locked last, because it is what
   * the other orders wait for.
   *
   * @param db The transaction.
   * @param cartId The cart.
   * @param payment The payment.
   * @returns The order.
   */
  async #write(db: Db, cartId: string, payment: PaymentRecord | null): Promise<WholeOrder> {
    const { carts, customers, orders, payments, promotions, supplierOrders, queue } = this.deps;
    const { cart, lines } = await carts.open(db, cartId);
    // At the moment when the payment was opened: a sale that ended since is still due.
    const priced = await carts.price(cart, lines, db, payment?.created_at);
    const { email, address } = await this.#assertReady(db, cart, priced);
    if (
      (payment?.amount ?? 0) !== priced.total ||
      (payment && payment.currency_code !== priced.currency_code)
    ) {
      throw conflict("The total of the cart has changed");
    }
    const subject_id = cart.subject_id;
    const customerId =
      cart.customer_id ??
      (await customers.ensure(db, {
        ...{ email, locale: cart.locale, subject_id },
        ...{ first_name: address.first_name, last_name: address.last_name, phone: address.phone },
      }));
    const affiliate = await this.#affiliateOf(db, cart, priced, email);
    const order = await orders.create(db, {
      ...{ priced, customerId, email, locale: cart.locale, regionId: cart.region_id },
      ...{ subjectId: subjectOf(subject_id, customerId), userAgent: cart.user_agent },
      source: sourceOf(cart),
      createdBy: cart.created_by,
      ...{ shippingAddress: address, billingAddress: cart.billing_address },
      affiliate: affiliate && { id: affiliate.id, source: affiliate.source },
    });
    await promotions.use(
      db,
      priced.code?.id ?? null,
      priced.discounts.map(({ promotion_id }) => promotion_id),
    );
    if (payment) await payments.attach(db, payment, order.id);
    await carts.close(db, cartId, order.id);
    await supplierOrders.prepare(db, {
      ...{ orderId: order.id, currencyCode: order.currency_code, parts: stockOf(order) },
      shipping: priced.shipping && {
        methodId: priced.shipping.quote.methodId,
        cost: priced.shipping.quote.cost,
        estimate: priced.shipping.quote.estimate,
      },
    });
    if (affiliate) await this.#credit(db, order, affiliate);
    await this.deps.onPlaced(db, { cart, order, payment });
    await this.#announce(db, order, cart);
    await queue.send(db, settleOrder, { id: order.id });
    await this.deps.stock.reserve(db, stockOf(order));
    return order;
  }

  /**
   * Check that a cart can be an order.
   *
   * @param db A transaction, or the database.
   * @param cart The cart.
   * @param priced Its prices, without what is not sold any more: its total is the one to pay.
   * @returns What an order cannot do without.
   */
  async #assertReady(
    db: Db,
    cart: CartRecord,
    priced: PricedCart,
  ): Promise<{ email: string; address: Address }> {
    const { email, shipping_address: address } = cart;
    if (priced.lines.length === 0) throw notAllowed("The cart is empty");
    if (!email) throw notAllowed("Give an email first");
    if (!address) throw notAllowed("Give a delivery address first");
    if (!priced.region.countries.includes(address.country_code)) {
      throw notAllowed("The store does not deliver to this country at these prices");
    }
    if (!priced.shipping) throw notAllowed("Choose how to ship first");
    const parts = partsOf(priced.lines);
    const stock = await readStock(
      db,
      parts.map(({ variant_id }) => variant_id),
    );
    const needs = new Map<string, number>();
    for (const { variant_id, quantity } of parts) {
      needs.set(variant_id, (needs.get(variant_id) ?? 0) + quantity);
    }
    if ([...needs].some(([id, quantity]) => quantity > (stock.get(id) ?? 0))) {
      throw conflict("There is not enough stock left");
    }
    if (priced.lines.some(({ interval_days }) => interval_days !== null)) {
      await this.#assertAgreed(db, cart, priced);
    }
    return { email, address };
  }

  /** @param db The database. @param cart A cart with a subscription. @param priced Its prices. */
  async #assertAgreed(db: Db, cart: CartRecord, priced: PricedCart): Promise<void> {
    if (!this.deps.config.flags.subscriptions) {
      throw notAllowed("This store has no subscriptions any more");
    }
    const customer = cart.customer_id
      ? await db
          .selectFrom("customer")
          .select("has_account")
          .where("id", "=", cart.customer_id)
          .executeTakeFirst()
      : undefined;
    if (!customer?.has_account) throw notAllowed("Sign in to subscribe");
    if (!cart.mandate_at) throw notAllowed("Agree to the automatic charges to subscribe");
    // Without a payment, there would be no card to charge at the next delivery.
    if (priced.total === 0) throw notAllowed("A subscription cannot start with a free order");
  }

  /** @param db The transaction. @param cart The cart. @param priced Its prices. @param email Who buys. @returns Who brought them, if they earn a commission. */
  async #affiliateOf(db: Db, cart: CartRecord, priced: PricedCart, email: string) {
    if (!this.deps.config.flags.affiliates) return null;
    const byCode = priced.code?.affiliate_id;
    const id = byCode ?? cart.affiliate_id;
    if (!id) return null;
    const rate = await this.deps.commissions.rateFor(db, id, email);
    const source = byCode ? ("CODE" as const) : ("LINK" as const);
    return rate === null ? null : { id, rate, source };
  }

  /** @param db The transaction. @param order The order. @param affiliate Who brought it. */
  async #credit(
    db: Db,
    order: WholeOrder,
    { id, rate, source }: { id: string; rate: number; source: "CODE" | "LINK" },
  ): Promise<void> {
    const { commissions, events } = this.deps;
    const { email, currency_code } = order;
    const credited = { id: order.id, email, currency_code, affiliate_id: id };
    await commissions.credit(db, { ...credited, base: netTotalOf(order) }, rate);
    await events.publish(
      {
        name: "affiliate.attributed",
        eventId: stableUuid(`affiliate.attributed:${order.id}`),
        ...{ subjectId: order.subject_id, customerId: order.customer_id },
        properties: { order_id: order.id, affiliate_id: id, source },
      },
      db,
    );
  }

  /** @param db The transaction. @param order The order. @param cart Its cart. */
  async #announce(db: Db, order: WholeOrder, cart: CartRecord): Promise<void> {
    const country = order.recipient?.country_code;
    await this.deps.events.publish(
      {
        name: "order.placed",
        eventId: placedEventId(cart.id),
        ...{ subjectId: order.subject_id, customerId: order.customer_id },
        ...{ userAgent: order.user_agent, occurredAt: order.created_at },
        properties: {
          ...{ order_id: order.id, order_number: order.number, cart_id: cart.id },
          items: order.lines.map(({ product_id, variant_id, quantity, unit_price }) => ({
            ...{ product_id: product_id!, variant_id: variant_id!, quantity, unit_price },
          })),
          ...{ value: order.total, currency: order.currency_code },
          ...(country && { country }),
        },
      },
      db,
    );
  }
}

/** @param cart A cart. @returns Who places its order. */
function sourceOf({ kind }: CartRecord) {
  if (kind === "RENEWAL") return "SUBSCRIPTION" as const;
  return kind === "OPERATOR" ? ("OPERATOR" as const) : ("STORE" as const);
}

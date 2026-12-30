import type { StoreConfig } from "@moduler/contracts";
import type {
  CardPayment,
  CheckoutResult,
  OpenedPayment,
  PlacedOrder,
} from "@moduler/contracts/shop";
import type { CartRecord, Carts, PricedCart } from "../cart/index.js";
import { partsOf } from "../catalog/index.js";
import type { Customers } from "../customers/index.js";
import type { Events } from "../events/index.js";
import type { Hooks, Kinds } from "../kernel/index.js";
import {
  type Fulfilments,
  type Orders,
  placedEventId,
  settleOrder,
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
import { subjectOf } from "../platform/subject.js";

/** Looks at a payment that changed, and places its order once it is accepted. */
export const followPayment = defineJob<{ id: string }>("follow-payment");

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
  fulfilments: Pick<Fulfilments, "open">;
  kinds: Pick<Kinds, "available" | "delivered" | "partsOf">;
  events: Pick<Events, "publish">;
  hooks: Pick<Hooks, "call">;
  logger: { warn(message: string): void };
  config: Pick<StoreConfig, "checkout">;
}

/**
 * Refuse an order that a customer has not paid yet while the store has no checkout.
 *
 * @param config The settings.
 * @throws {StoreError} If the checkout is turned off.
 */
export function assertOpen({ checkout }: Pick<StoreConfig, "checkout">): void {
  if (checkout.disabled)
    throw notAllowed("The checkout is currently disabled. Please retry later.");
}

/** Makes an order of a cart: once, at the price that the customer paid, or not at all. */
export class Checkout {
  /** @param deps The carts, the payments, the orders and the modules. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Open the payment of a cart.
   *
   * @param cartId The cart.
   * @param choice How the customer pays.
   * @returns What the page shows next.
   * @throws {StoreError} If the store has no checkout, if the cart cannot become an order, or if its
   *   total changed.
   */
  async pay(cartId: string, choice: PaymentChoice): Promise<OpenedPayment> {
    const { db, carts, adapters, payments, config } = this.deps;
    assertOpen(config);
    const { provider, savesCard = false } = choice;
    const { cart, lines } = await carts.open(db, cartId);
    const priced = await carts.price(cart, lines);
    const { email, address, needsCard } = await this.#assertReady(db, cart, priced);
    if (choice.total !== undefined && choice.total !== priced.total) {
      throw conflict("The total of the cart has changed");
    }
    if (priced.total === 0) throw notAllowed("There is nothing to pay");
    if (!adapters.isOn(provider)) throw notAllowed("This payment is not offered");
    if (needsCard && !savesCard) {
      throw notAllowed("This order is paid with a card saved for later charges");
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
   * Pay a cart with a card that the customer saved, and place its order. It also serves the charges
   * that a customer agreed to before, which go on while the store has no checkout.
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
    // Who has paid gets their order, even if the checkout was turned off since.
    if (!payment) assertOpen(this.deps.config);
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
   * Write an order down, with all that it changes. What the products take, such as their stock, is
   * locked last, because it is what the other orders wait for.
   *
   * @param db The transaction.
   * @param cartId The cart.
   * @param payment The payment.
   * @returns The order.
   */
  async #write(db: Db, cartId: string, payment: PaymentRecord | null): Promise<WholeOrder> {
    const { carts, customers, orders, payments, hooks, fulfilments, kinds, queue } = this.deps;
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
    const order = await orders.create(db, {
      ...{ priced, customerId, email, locale: cart.locale, regionId: cart.region_id },
      ...{ subjectId: subjectOf(subject_id, customerId), userAgent: cart.user_agent },
      source: sourceOf(cart),
      createdBy: cart.created_by,
      ...{ shippingAddress: address, billingAddress: cart.billing_address },
    });
    if (payment) await payments.attach(db, payment, order.id);
    await carts.close(db, cartId, order.id);
    await fulfilments.open(db, order);
    const parts = kinds.partsOf(order);
    for (const { kind, order: part } of parts) {
      await kind.place(db, { order: part, shipping: priced.shipping });
    }
    await hooks.call("order.placed", db, { cart, order, payment, priced });
    await this.#announce(db, order, cart);
    await queue.send(db, settleOrder, { id: order.id });
    for (const { kind, order: part } of parts) await kind.reserve?.(db, { order: part });
    return order;
  }

  /**
   * Check that a cart can be an order.
   *
   * @param db A transaction, or the database.
   * @param cart The cart.
   * @param priced Its prices, without what is not sold any more: its total is the one to pay.
   * @returns What an order cannot do without, and whether its card is charged again later.
   */
  async #assertReady(
    db: Db,
    cart: CartRecord,
    priced: PricedCart,
  ): Promise<{ email: string; address: Address; needsCard: boolean }> {
    const { email, shipping_address: address } = cart;
    if (priced.lines.length === 0) throw notAllowed("The cart is empty");
    if (!email) throw notAllowed("Give an email first");
    if (!address) throw notAllowed("Give an address first");
    if (!priced.region.countries.includes(address.country_code)) {
      throw notAllowed("The store does not deliver to this country at these prices");
    }
    const { kinds } = this.deps;
    if (!priced.shipping && kinds.delivered(priced.lines).length > 0) {
      throw notAllowed("Choose how to ship first");
    }
    const parts = partsOf(priced.lines);
    const stock = await kinds.available(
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
    const answers = await this.deps.hooks.call("order.checking", db, { cart, priced });
    return { email, address, needsCard: answers.some(({ answer }) => answer.savesCard) };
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

/** @param cart A cart. @returns Who places its order: the store, an operator or a module. */
const sourceOf = ({ kind }: CartRecord): string => (kind === "ONE_CLICK" ? "STORE" : kind);

import type { StoreConfig } from "@moduler/contracts";
import type { CardPayment, OneClickSummary } from "@moduler/contracts/shop";
import { type AccountCarts, summarize } from "../cart/index.js";
import type { CustomerRecord, Customers } from "../customers/index.js";
import { describeCard, type SavedCards } from "../payments/index.js";
import type { Db } from "../platform/database.js";
import { notAllowed, notFound } from "../platform/errors.js";
import { assertOpen, type Checkout } from "./checkout.js";

interface Dependencies {
  db: Db;
  accountCarts: AccountCarts;
  customers: Pick<Customers, "address">;
  cards: Pick<SavedCards, "usable" | "get">;
  checkout: Pick<Checkout, "payWithCard">;
  config: Pick<StoreConfig, "checkout">;
}

/** Sells to a signed-in customer with their address and a card that they saved. */
export class OneClick {
  /** @param deps The carts, the cards and the checkout. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Show what a customer is about to buy. Nothing is paid before they confirm it.
   *
   * @param customer The customer.
   * @param items What they buy.
   * @returns The cart, and the cards that they can choose.
   */
  async prepare(
    customer: CustomerRecord,
    items: readonly { variant_id: string; quantity: number }[],
  ): Promise<OneClickSummary> {
    const { accountCarts, customers, cards, config } = this.deps;
    assertOpen(config);
    if (!config.checkout.oneClickBuy) throw notAllowed("This store has no one-click purchase");
    const [address, saved] = await Promise.all([
      customers.address(customer.id),
      cards.usable(customer.id),
    ]);
    if (saved.length === 0) throw notAllowed("No saved card");
    if (!address) throw notAllowed("Choose a delivery address first");
    const { id, priced } = await accountCarts.build({
      customer,
      address,
      items,
      kind: "ONE_CLICK",
    });
    return { cart: summarize(id, priced, address), cards: saved.map(describeCard) };
  }

  /** @param customer The customer. @param cartId The cart that they confirmed. @param cardId Their card. @returns The order, or what they confirm first. */
  async pay(customer: CustomerRecord, cartId: string, cardId: string): Promise<CardPayment> {
    const { db, cards, checkout, config } = this.deps;
    assertOpen(config);
    const cart = await db
      .selectFrom("cart")
      .select("id")
      .where("id", "=", cartId)
      .where("customer_id", "=", customer.id)
      .where("kind", "=", "ONE_CLICK")
      .executeTakeFirst();
    if (!cart) throw notFound("Unknown cart");
    return checkout.payWithCard(cartId, await cards.get(customer.id, cardId), false);
  }
}

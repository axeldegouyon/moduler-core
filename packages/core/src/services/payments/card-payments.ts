import {
  completeCartWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPaymentSessionsWorkflow,
} from "@medusajs/medusa/core-flows";
import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import type { SavedCard, SavedCards } from "./saved-cards";

const LOCK_TIMEOUT_S = 30;
/** Statuses of a session that already holds money, or waits for the customer. */
const USABLE = ["authorized", "captured", "requires_more"];

interface Session {
  id: string;
  provider_id: string;
  status: string;
  amount: unknown;
  data: Record<string, unknown> | null;
}

/** What pays a cart. */
interface CardPayment {
  customerId: string;
  card: Pick<SavedCard, "id" | "provider_id">;
  /** True when the customer is absent, as for a subscription. */
  offSession?: boolean;
}

/** The order was placed, or the bank wants the customer to confirm in the browser. */
export type CardPaymentResult =
  | { status: "PAID"; orderId: string }
  | {
      status: "CONFIRMATION_REQUIRED";
      /** The payment module whose browser part asks the customer. */
      provider: string;
      clientSecret: string;
    };

/** Raised when a card is refused. The code comes from the bank or the provider. */
export class CardRefusedError extends MedusaError {
  /** @param reason Why, as a code. */
  constructor(readonly reason: string) {
    super(MedusaError.Types.PAYMENT_AUTHORIZATION_ERROR, `The card was refused: ${reason}`, reason);
  }
}

/** Pays a cart with a card saved before, and places its order. */
export class CardPayments {
  /** @param container Medusa's container. @param cards Reads the payments by card. */
  constructor(
    private readonly container: MedusaContainer,
    private readonly cards: Pick<SavedCards, "keeperOf" | "read">,
  ) {}

  /**
   * Pay a cart. The money is only held here; it is captured with the order. Calling it again
   * for the same cart, at the same time or later, never charges twice.
   *
   * @param cartId The cart.
   * @param payment The customer, their card, and whether they are absent.
   * @returns The order, or what the customer must confirm.
   * @throws {CardRefusedError} If the card is refused.
   */
  async pay(cartId: string, payment: CardPayment): Promise<CardPaymentResult> {
    return this.container
      .resolve(Modules.LOCKING)
      .execute(`moduler:pay:${cartId}`, () => this.payAlone(cartId, payment), {
        timeout: LOCK_TIMEOUT_S,
      });
  }

  /**
   * Tell whether a payment was already started for a cart.
   *
   * @param cartId The cart.
   * @returns True when starting another cart could charge the customer twice.
   */
  async isStarted(cartId: string): Promise<boolean> {
    const { completed, session } = await this.read(cartId);
    return completed || (session !== undefined && USABLE.includes(session.status));
  }

  /** @param cartId The cart. @param payment What pays it. @returns The result; the caller holds the lock. */
  private async payAlone(cartId: string, payment: CardPayment): Promise<CardPaymentResult> {
    const { completed, collectionId, session } = await this.read(cartId);
    if (completed) return this.complete(cartId);
    const usable = session && USABLE.includes(session.status);
    if (!usable || this.cards.read(session)?.cardId !== payment.card.id) {
      await this.start(cartId, collectionId, payment);
    }
    return this.complete(cartId);
  }

  /**
   * Ask the provider of the card to hold the money.
   *
   * @param cartId The cart.
   * @param collectionId Its payment collection, if it has one.
   * @param payment What pays it.
   * @throws {CardRefusedError} If the card is refused.
   */
  private async start(
    cartId: string,
    collectionId: string | undefined,
    { customerId, card, offSession = false }: CardPayment,
  ): Promise<void> {
    const keeper = this.cards.keeperOf(card.provider_id);
    if (!keeper) throw new CardRefusedError("card_removed");
    let paymentCollectionId = collectionId;
    if (!paymentCollectionId) {
      const { result } = await createPaymentCollectionForCartWorkflow(this.container).run({
        input: { cart_id: cartId },
      });
      paymentCollectionId = result.id;
    }
    const { result } = await createPaymentSessionsWorkflow(this.container).run({
      input: {
        payment_collection_id: paymentCollectionId,
        provider_id: card.provider_id,
        customer_id: customerId,
        data: keeper.port.charge(card.id, offSession),
      },
    });
    this.assertAccepted(result as unknown as Session);
  }

  /**
   * Place the order of a cart whose payment was started.
   *
   * @param cartId The cart.
   * @returns The order, or what the customer must confirm.
   */
  private async complete(cartId: string): Promise<CardPaymentResult> {
    const { completed, session } = await this.read(cartId);
    if (!completed && session?.status === "requires_more") {
      // The customer may have confirmed since: the provider knows, the stored status does not.
      const payment = await this.container
        .resolve(Modules.PAYMENT)
        .authorizePaymentSession(session.id, {})
        .catch(() => null);
      if (!payment) {
        const current = (await this.read(cartId)).session ?? session;
        this.assertAccepted(current);
        return {
          status: "CONFIRMATION_REQUIRED",
          provider: this.cards.keeperOf(current.provider_id)!.name,
          clientSecret: this.cards.read(current)!.clientSecret!,
        };
      }
    }
    const { result } = await completeCartWorkflow(this.container).run({ input: { id: cartId } });
    return { status: "PAID", orderId: result.id };
  }

  /** @param cartId The cart. @returns What is known of its payment. */
  private async read(cartId: string) {
    const { data } = await this.container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "cart",
      fields: ["completed_at", "payment_collection.id", "payment_collection.payment_sessions.*"],
      filters: { id: cartId },
    });
    const [cart] = data as unknown as {
      completed_at: string | null;
      payment_collection?: { id: string; payment_sessions?: Session[] } | null;
    }[];
    if (!cart) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Unknown cart");
    return {
      completed: Boolean(cart.completed_at),
      collectionId: cart.payment_collection?.id,
      session: cart.payment_collection?.payment_sessions?.find((session) =>
        this.cards.keeperOf(session.provider_id),
      ),
    };
  }

  /** @param session A session. @throws {CardRefusedError} If the card was refused. */
  private assertAccepted(session: Session): void {
    const refusal = this.cards.read(session)?.refusal;
    if (refusal) throw new CardRefusedError(refusal);
    if (!USABLE.includes(session.status)) throw new CardRefusedError("not_authorized");
  }
}

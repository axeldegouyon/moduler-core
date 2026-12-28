import type { MedusaContainer } from "@medusajs/framework/types";
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils";
import type { CardDetails, CardPaymentView, CardPort } from "@moduler/config";

/** A payment module that keeps cards. */
export interface CardKeeper {
  /** The name of the module. */
  name: string;
  /** Whether it is turned on: one that is not takes no new order, but keeps the cards it has. */
  isOn: boolean;
  port: CardPort;
}

export interface SavedCard extends CardDetails {
  id: string;
  /** Medusa's id of the provider that keeps it. */
  provider_id: string;
}

/** Lists and removes the cards a customer saved. The providers keep them; nothing is copied here. */
export class SavedCards {
  /** @param container Medusa's container. @param keepers What keeps cards, by Medusa's id of the provider. */
  constructor(
    private readonly container: MedusaContainer,
    private readonly keepers: ReadonlyMap<string, CardKeeper>,
  ) {}

  /** @param providerId Medusa's id of a provider. @returns What keeps its cards, if it can. */
  keeperOf(providerId: string): CardKeeper | undefined {
    return this.keepers.get(providerId);
  }

  /**
   * Read a payment.
   *
   * @param payment The payment, or a session.
   * @returns What it says about its card; null with a provider that keeps none.
   */
  read(payment: {
    provider_id: string;
    data: Readonly<Record<string, unknown>> | null;
  }): CardPaymentView | null {
    return this.keepers.get(payment.provider_id)?.port.read(payment.data ?? {}) ?? null;
  }

  /**
   * List every card of a customer, also those of a payment that was turned off.
   *
   * @param customerId The signed-in customer.
   * @returns The cards, without anything that could pay.
   */
  async list(customerId: string): Promise<SavedCard[]> {
    const holders = await this.accountHolders(customerId);
    const lists = await Promise.all(
      holders.map(async (holder) => {
        const { provider_id } = holder;
        const { port } = this.keepers.get(provider_id)!;
        const methods = await this.container.resolve(Modules.PAYMENT).listPaymentMethods({
          provider_id,
          context: { account_holder: holder } as never,
        });
        return methods.flatMap(({ id, data }) => {
          const card = port.describe(data);
          return card ? [{ id, provider_id, ...card }] : [];
        });
      }),
    );
    return lists.flat();
  }

  /** @param customerId The signed-in customer. @returns The cards that can pay a new order. */
  async usable(customerId: string): Promise<SavedCard[]> {
    const cards = await this.list(customerId);
    return cards.filter(({ provider_id }) => this.keepers.get(provider_id)!.isOn);
  }

  /**
   * Find a card that can pay a new order.
   *
   * @param customerId The signed-in customer.
   * @param cardId The card.
   * @returns The card.
   * @throws {MedusaError} If the customer has no such card.
   */
  async retrieve(customerId: string, cardId: string): Promise<SavedCard> {
    return find(await this.usable(customerId), cardId);
  }

  /**
   * Remove a card from where it is kept.
   *
   * @param customerId The signed-in customer.
   * @param cardId The card.
   * @throws {MedusaError} If the customer has no such card.
   */
  async remove(customerId: string, cardId: string): Promise<void> {
    const { provider_id } = find(await this.list(customerId), cardId);
    await this.container.resolve(Modules.PAYMENT).deletePaymentMethods({
      id: cardId,
      provider_id,
      data: { id: cardId },
    });
  }

  /** @param customerId A customer. @returns Their accounts at the providers that keep cards. */
  private async accountHolders(customerId: string) {
    const { data } = await this.container.resolve(ContainerRegistrationKeys.QUERY).graph({
      entity: "customer",
      fields: ["account_holders.*"],
      filters: { id: customerId },
    });
    const [customer] = data as unknown as {
      account_holders?: ({ provider_id: string; data: Record<string, unknown> } | null)[];
    }[];
    return (customer?.account_holders ?? []).flatMap((holder) =>
      holder && this.keepers.has(holder.provider_id) ? [holder] : [],
    );
  }
}

/** @param cards Cards. @param id One of them. @returns It. @throws {MedusaError} If it is not there. */
function find(cards: readonly SavedCard[], id: string): SavedCard {
  const card = cards.find((one) => one.id === id);
  if (!card) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Unknown card");
  return card;
}

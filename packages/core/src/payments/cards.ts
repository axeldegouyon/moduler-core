import type { SavedCard } from "@moduler/contracts/shop";
import type { Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import type { PaymentAdapters } from "./adapters.js";

/** A card, with who keeps it. */
export interface CustomerCard extends SavedCard {
  provider: string;
  customerRef: string;
}

/** The cards of the customers. The providers keep them; the store only knows whom to ask. */
export class SavedCards {
  /** @param deps The database and the modules. */
  constructor(private readonly deps: { db: Db; adapters: PaymentAdapters }) {}

  /** @param customerId A customer. @returns Their cards, also at a provider that was turned off. */
  async list(customerId: string): Promise<CustomerCard[]> {
    const { db, adapters } = this.deps;
    const known = await db
      .selectFrom("payment_customer")
      .select(["provider", "provider_ref"])
      .where("customer_id", "=", customerId)
      .execute();
    const lists = await Promise.all(
      known.map(async ({ provider, provider_ref: customerRef }) => {
        const cards = (await adapters.find(provider)?.cards?.list(customerRef)) ?? [];
        return cards.map((card) => ({ ...card, provider, customerRef }));
      }),
    );
    return lists.flat();
  }

  /** @param customerId A customer. @returns The cards that can be charged now. */
  async usable(customerId: string): Promise<CustomerCard[]> {
    const cards = await this.list(customerId);
    return cards.filter(({ provider }) => this.deps.adapters.isOn(provider));
  }

  /** @param customerId A customer. @param cardId A card. @returns It. @throws {StoreError} If it is not one of theirs. */
  async get(customerId: string, cardId: string): Promise<CustomerCard> {
    return find(await this.usable(customerId), cardId);
  }

  /** @param customerId A customer. @param cardId A card, which its provider forgets. */
  async remove(customerId: string, cardId: string): Promise<void> {
    const { provider, customerRef } = find(await this.list(customerId), cardId);
    await this.deps.adapters.get(provider).cards!.remove(customerRef, cardId);
  }

  /** @param customerId Someone who leaves: their providers forget their cards, and the store their name there. */
  async forget(customerId: string): Promise<void> {
    for (const card of await this.list(customerId)) await this.remove(customerId, card.id);
    await this.deps.db
      .deleteFrom("payment_customer")
      .where("customer_id", "=", customerId)
      .execute();
  }
}

/** @param card A card. @returns What its customer may see of it. */
export function describeCard({ id, brand, last4, exp_month, exp_year }: CustomerCard): SavedCard {
  return { id, brand, last4, exp_month, exp_year };
}

/** @param cards Cards. @param id One. @returns It. */
function find(cards: readonly CustomerCard[], id: string): CustomerCard {
  const card = cards.find((one) => one.id === id);
  if (!card) throw notFound("Unknown card");
  return card;
}

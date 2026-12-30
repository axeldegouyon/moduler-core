import { createHash } from "node:crypto";
import type { CardPort, KeptCard } from "@moduler/sdk/service";
import { type StripeClient, StripeError } from "./client.ts";

interface PaymentMethod {
  id: string;
  card?: { brand: string; last4: string; exp_month: number; exp_year: number };
}

/** The cards that Stripe keeps for the customers of the store. */
export class StripeCards implements CardPort {
  readonly #client: StripeClient;

  /** @param client Stripe's API. */
  constructor(client: StripeClient) {
    this.#client = client;
  }

  /** @inheritdoc */
  async remember(customer: { id: string; email: string; name: string | null }): Promise<string> {
    const { id: customer_id, email, name } = customer;
    // Stripe refuses a key that comes back with another email.
    const digest = createHash("sha256").update(JSON.stringify([customer_id, email, name]));
    const { id } = await this.#client.post<{ id: string }>(
      "/v1/customers",
      { email, name, metadata: { customer_id } },
      `customer-${digest.digest("hex")}`,
    );
    return id;
  }

  /** @inheritdoc */
  async list(customerRef: string): Promise<KeptCard[]> {
    try {
      const { data } = await this.#client.get<{ data: PaymentMethod[] }>(
        `/v1/customers/${encodeURIComponent(customerRef)}/payment_methods`,
        { type: "card", limit: 100 },
      );
      return data.flatMap(({ id, card }) => {
        if (!card) return [];
        const { brand, last4, exp_month, exp_year } = card;
        return [{ id, brand, last4, exp_month, exp_year }];
      });
    } catch (error) {
      // Somebody deleted the customer in the dashboard of Stripe.
      if (error instanceof StripeError && error.status === 404) return [];
      throw error;
    }
  }

  /** @inheritdoc */
  async remove(customerRef: string, cardId: string): Promise<void> {
    try {
      await this.#client.post(`/v1/payment_methods/${encodeURIComponent(cardId)}/detach`);
    } catch (error) {
      const cards = await this.list(customerRef);
      if (cards.some(({ id }) => id === cardId)) throw error;
    }
  }
}

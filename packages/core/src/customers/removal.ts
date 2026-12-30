import type { Hooks } from "../kernel/index.js";
import type { SavedCards } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import type { Customers } from "./customers.js";

interface Dependencies {
  db: Db;
  changes: Changes;
  customers: Pick<Customers, "close">;
  hooks: Pick<Hooks, "call">;
  cards: Pick<SavedCards, "forget">;
}

/** Closes the account of a customer. */
export class CustomerRemoval {
  /** @param deps What a customer has. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Remove a customer: their account, their cards and what charges them. The orders stay.
   *
   * @param id The customer.
   * @throws {StoreError} If there is none.
   */
  async remove(id: string): Promise<void> {
    const { db, changes, customers } = this.deps;
    const known = await db
      .selectFrom("customer")
      .select("id")
      .where("id", "=", id)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    if (!known) throw notFound("Unknown customer");
    await this.stopCharges(id);
    await changes.run((transaction) => customers.close(transaction, id));
  }

  /** @param customerId Someone who must not be charged any more. */
  async stopCharges(customerId: string): Promise<void> {
    const { changes, hooks, cards } = this.deps;
    // First: nothing is charged any more, even if a provider does not answer about its cards.
    await changes.run((db) => hooks.call("customer.leaving", db, { customerId }));
    await cards.forget(customerId);
  }
}

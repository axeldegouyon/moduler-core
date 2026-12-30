import type { Contact, ContactResolver, OutboundEvent } from "@moduler/contracts";
import type { Db } from "../platform/database.js";

/** Finds whom an event is about, for the tools that write to them. */
export class Contacts implements ContactResolver {
  /** @param db The database. */
  constructor(private readonly db: Db) {}

  /** @inheritdoc */
  async resolve({ properties, customerId, subjectId }: OutboundEvent): Promise<Contact | null> {
    const { order_id, cart_id } = properties as { order_id?: string; cart_id?: string };
    return (
      (order_id ? await this.#fromOrder(order_id) : null) ??
      (cart_id ? await this.#fromCart(cart_id) : null) ??
      (customerId ? await this.#fromCustomer("id", customerId) : null) ??
      (await this.#fromCustomer("subject_id", subjectId))
    );
  }

  /** @param id An order. @returns Who placed it. */
  async #fromOrder(id: string): Promise<Contact | null> {
    const row = await this.db
      .selectFrom("order")
      .leftJoin("order_address as address", (join) =>
        join.onRef("address.order_id", "=", "order.id").on("address.kind", "=", "SHIPPING"),
      )
      .select(["order.email", "order.locale", "address.phone", "address.first_name"])
      .where("order.id", "=", id)
      .executeTakeFirst();
    return row
      ? { email: row.email, locale: row.locale, phone: row.phone, firstName: row.first_name }
      : null;
  }

  /** @param id A cart. @returns Who filled it, if they gave their email. */
  async #fromCart(id: string): Promise<Contact | null> {
    const row = await this.db
      .selectFrom("cart")
      .select(["email", "locale", "shipping_address"])
      .where("id", "=", id)
      .executeTakeFirst();
    if (!row?.email) return null;
    const { phone, first_name } = row.shipping_address ?? {};
    return { email: row.email, locale: row.locale, phone, firstName: first_name };
  }

  /** @param column How they are known. @param value Their id. @returns The customer. */
  async #fromCustomer(column: "id" | "subject_id", value: string): Promise<Contact | null> {
    const row = await this.db
      .selectFrom("customer")
      .select(["email", "phone", "first_name", "locale"])
      .where(column, "=", value)
      .where("deleted_at", "is", null)
      .orderBy("created_at", "desc")
      .limit(1)
      .executeTakeFirst();
    return row
      ? { email: row.email, phone: row.phone, firstName: row.first_name, locale: row.locale }
      : null;
  }
}

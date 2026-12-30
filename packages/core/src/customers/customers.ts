import type { StoreConfig } from "@moduler/contracts";
import type { Account, AccountOrder, SavedAddress } from "@moduler/contracts/shop";
import type { Selectable } from "kysely";
import { sql } from "kysely";
import type { Audience } from "../accounts/index.js";
import type { CartOwner } from "../cart/index.js";
import type { Hooks } from "../kernel/index.js";
import type { Address } from "../platform/address.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, anywhere, type Db, isDuplicate } from "../platform/database.js";
import { conflict, invalid, notAllowed, notFound, unauthorized } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { Sessions } from "../platform/sessions.js";
import { ERASED } from "../platform/subject.js";
import type { CustomerAddressTable, CustomerTable } from "./tables.js";

export type CustomerRecord = Selectable<CustomerTable>;
export type CustomerAddressRecord = Selectable<CustomerAddressTable>;

/** An account keeps its last orders at hand, not a whole life of them. */
const MAX_ORDERS = 50;
const MAX_ADDRESSES = 50;

/** What a checkout or a form says of someone. */
export interface Person {
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  phone?: string | null;
  locale?: string | null;
  subject_id?: string | null;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  sessions: Sessions;
  hooks: Pick<Hooks, "call">;
  config: Pick<StoreConfig, "security">;
}

/** The customers and their addresses. One email is one person, with an account or without. */
export class Customers {
  /** @param deps The database and the sessions. */
  constructor(private readonly deps: Dependencies) {}

  /** How they sign in: whoever reads an email may have an account with it. */
  get audience(): Audience {
    return {
      ...{ name: "customer", template: "customer_sign_in", page: "account/sign-in" },
      sessionDays: this.deps.config.security.customerSessionDays,
      enter: (db, email) => this.openAccount(db, email),
    };
  }

  /**
   * Find who makes a request.
   *
   * @param request The request.
   * @returns The customer; null when nobody is signed in.
   * @throws {StoreError} If the session has ended, or if the account was closed since.
   */
  async signedIn(request: Request): Promise<CustomerRecord | null> {
    const session = await this.deps.sessions.read(request, "customer");
    if (!session) return null;
    const customer = await this.deps.db
      .selectFrom("customer")
      .selectAll()
      .where("id", "=", session.id)
      .where("has_account", "=", true)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    if (!customer) throw unauthorized("Sign in again");
    return customer;
  }

  /** @param request A request. @returns What a cart keeps of who makes it. */
  async ownerOf(request: Request): Promise<CartOwner> {
    const customer = await this.signedIn(request);
    if (!customer) return {};
    return {
      customer_id: customer.id,
      email: customer.email,
      ...(customer.subject_id && { subject_id: customer.subject_id }),
    };
  }

  /**
   * Find a customer by their email, or write down a new one.
   *
   * @param db The transaction.
   * @param person What is known of them. It completes the row, and never replaces what it says.
   * @returns Their id.
   */
  async ensure(db: Db, person: Person): Promise<string> {
    const values = {
      first_name: person.first_name || null,
      last_name: person.last_name || null,
      phone: person.phone || null,
      locale: person.locale || null,
      subject_id: person.subject_id || null,
    };
    const row = await db
      .insertInto("customer")
      .values({ id: newId("cus"), email: person.email.trim().toLowerCase(), ...values })
      .onConflict((conflict) =>
        conflict
          .column("email")
          .where("deleted_at", "is", null)
          .doUpdateSet((set) => ({
            first_name: set.fn.coalesce("customer.first_name", "excluded.first_name"),
            last_name: set.fn.coalesce("customer.last_name", "excluded.last_name"),
            phone: set.fn.coalesce("customer.phone", "excluded.phone"),
            locale: set.fn.coalesce("customer.locale", "excluded.locale"),
            subject_id: set.fn.coalesce("customer.subject_id", "excluded.subject_id"),
            updated_at: new Date(),
          })),
      )
      .returning("id")
      .executeTakeFirstOrThrow();
    return row.id;
  }

  /** @param db The transaction. @param email Whose account to open. It holds the orders that they placed before. @returns Their id. */
  async openAccount(db: Db, email: string): Promise<string> {
    const id = await this.ensure(db, { email });
    await db
      .updateTable("customer")
      .set({ has_account: true })
      .where("id", "=", id)
      .where("has_account", "=", false)
      .execute();
    return id;
  }

  /** @param customer A customer. @returns What their page shows, without the cards. */
  async profile(customer: CustomerRecord): Promise<Omit<Account, "cards">> {
    const [addresses, orders] = await Promise.all([
      this.addresses(customer.id),
      this.#orders(customer.id),
    ]);
    return {
      email: customer.email,
      first_name: customer.first_name,
      last_name: customer.last_name,
      addresses: addresses.map(savedAddress),
      orders,
    };
  }

  /** @param id A customer. @returns Their addresses, the one used by default first. */
  addresses(id: string): Promise<CustomerAddressRecord[]> {
    return this.deps.db
      .selectFrom("customer_address")
      .selectAll()
      .where("customer_id", "=", id)
      .where("deleted_at", "is", null)
      .orderBy("is_default", "desc")
      .orderBy("created_at")
      .execute();
  }

  /**
   * Find where to deliver.
   *
   * @param customerId The customer.
   * @param addressId The address; the default one when it is not given.
   * @param db A transaction, if there is one.
   * @returns The address, or undefined.
   */
  address(
    customerId: string,
    addressId?: string,
    db: Db = this.deps.db,
  ): Promise<CustomerAddressRecord | undefined> {
    const own = db
      .selectFrom("customer_address")
      .selectAll()
      .where("customer_id", "=", customerId)
      .where("deleted_at", "is", null);
    return (
      addressId ? own.where("id", "=", addressId) : own.where("is_default", "=", true)
    ).executeTakeFirst();
  }

  /**
   * Add an address, or change one.
   *
   * @param customerId The customer.
   * @param id The address; null for a new one.
   * @param input The address.
   * @param isDefault Whether it becomes the one used by default. The first one always is.
   * @returns The address.
   */
  async saveAddress(
    customerId: string,
    id: string | null,
    input: Address,
    isDefault = false,
  ): Promise<SavedAddress> {
    return this.deps.changes.run(async (db) => {
      await db
        .selectFrom("customer")
        .select("id")
        .where("id", "=", customerId)
        .forUpdate()
        .execute();
      const known = await db
        .selectFrom("customer_address")
        .select(["id", "is_default"])
        .where("customer_id", "=", customerId)
        .where("deleted_at", "is", null)
        .execute();
      if (id && !known.some((one) => one.id === id)) throw notFound("Unknown address");
      if (!id && known.length >= MAX_ADDRESSES) throw notAllowed("The address book is full");
      const becomesDefault = isDefault || known.length === 0;
      if (becomesDefault) {
        await db
          .updateTable("customer_address")
          .set({ is_default: false })
          .where("customer_id", "=", customerId)
          .where("is_default", "=", true)
          .execute();
      }
      const values = {
        first_name: input.first_name,
        last_name: input.last_name,
        company: input.company ?? null,
        address_1: input.address_1,
        address_2: input.address_2 ?? null,
        postal_code: input.postal_code,
        city: input.city,
        province: input.province ?? null,
        country_code: input.country_code,
        phone: input.phone ?? null,
        ...(becomesDefault && { is_default: true }),
        updated_at: new Date(),
      };
      const row = id
        ? await db
            .updateTable("customer_address")
            .set(values)
            .where("id", "=", id)
            .returningAll()
            .executeTakeFirstOrThrow()
        : await db
            .insertInto("customer_address")
            .values({ id: newId("addr"), customer_id: customerId, ...values })
            .returningAll()
            .executeTakeFirstOrThrow();
      return savedAddress(row);
    });
  }

  /**
   * Keep the address of an order in the book of its customer, once.
   *
   * @param db The transaction.
   * @param customerId The customer.
   * @param address The address.
   * @returns Its id in the book.
   */
  async keepAddress(db: Db, customerId: string, address: Address): Promise<string> {
    const known = await db
      .selectFrom("customer_address")
      .selectAll()
      .where("customer_id", "=", customerId)
      .where("deleted_at", "is", null)
      .execute();
    const lineOf = (one: CustomerAddressRecord | Address) =>
      [one.first_name, one.last_name, one.address_1, one.address_2, one.postal_code, one.city]
        .concat(one.country_code)
        .map((part) => (part ?? "").trim().toLowerCase())
        .join("|");
    const same = known.find((one) => lineOf(one) === lineOf(address));
    if (same) return same.id;
    const id = newId("addr");
    await db
      .insertInto("customer_address")
      .values({
        ...{ id, customer_id: customerId, is_default: known.length === 0 },
        first_name: address.first_name,
        last_name: address.last_name,
        company: address.company ?? null,
        address_1: address.address_1,
        address_2: address.address_2 ?? null,
        postal_code: address.postal_code,
        city: address.city,
        province: address.province ?? null,
        country_code: address.country_code,
        phone: address.phone ?? null,
      })
      .execute();
    return id;
  }

  /**
   * Take an address out of the book.
   *
   * @param customerId The customer.
   * @param id The address.
   * @throws {StoreError} If a module still delivers there.
   */
  async removeAddress(customerId: string, id: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      await this.deps.hooks.call("address.removing", db, { customerId, addressId: id });
      const removed = await db
        .updateTable("customer_address")
        .set({ deleted_at: new Date(), is_default: false })
        .where("id", "=", id)
        .where("customer_id", "=", customerId)
        .where("deleted_at", "is", null)
        .returning("id")
        .executeTakeFirst();
      if (!removed) throw notFound("Unknown address");
      const next = await db
        .selectFrom("customer_address")
        .select(["id", "is_default"])
        .where("customer_id", "=", customerId)
        .where("deleted_at", "is", null)
        .orderBy("is_default", "desc")
        .orderBy("created_at")
        .limit(1)
        .executeTakeFirst();
      if (next && !next.is_default) {
        await db
          .updateTable("customer_address")
          .set({ is_default: true })
          .where("id", "=", next.id)
          .execute();
      }
    });
  }

  /**
   * List the customers for the admin, the last one first.
   *
   * @param page Which ones.
   * @returns The customers with what they bought, and how many there are.
   */
  async list({ q, limit, offset }: { q?: string; limit: number; offset: number }) {
    const { db } = this.deps;
    const found = db
      .selectFrom("customer")
      .where("deleted_at", "is", null)
      .where("email", "not like", `%${ERASED}`)
      .$if(Boolean(q), (query) =>
        query.where((row) =>
          row.or([
            row("email", "ilike", anywhere(q!)),
            row(sql<string>`concat_ws(' ', first_name, last_name)`, "ilike", anywhere(q!)),
            row("id", "=", q!),
          ]),
        ),
      );
    const [page, { count }] = await Promise.all([
      found
        .select(["id", "email", "first_name", "last_name", "has_account", "created_at"])
        .orderBy("created_at", "desc")
        .orderBy("id")
        .limit(limit)
        .offset(offset)
        .execute(),
      found.select(sql<number>`count(*)`.as("count")).executeTakeFirstOrThrow(),
    ]);
    const bought = await db
      .selectFrom("order")
      .select(["customer_id", "currency_code"])
      .select([sql<number>`count(*)`.as("orders"), sql<number>`sum(total)`.as("total")])
      .where("customer_id", "=", anyOf(page.map(({ id }) => id)))
      .where("status", "=", "OPEN")
      .groupBy(["customer_id", "currency_code"])
      .execute();
    const customers = page.map((customer) => ({
      ...customer,
      bought: bought.flatMap(({ customer_id, ...sums }) =>
        customer_id === customer.id ? [sums] : [],
      ),
    }));
    return { customers, count };
  }

  /** @param id A customer. @returns Everything that their page in the admin shows. */
  async read(id: string) {
    const customer = await this.deps.db
      .selectFrom("customer")
      .selectAll()
      .where("id", "=", id)
      .where("deleted_at", "is", null)
      .executeTakeFirst();
    if (!customer) throw notFound("Unknown customer");
    const [addresses, orders] = await Promise.all([this.addresses(id), this.#orders(id)]);
    return { customer, addresses, orders };
  }

  /**
   * Correct what the store knows of a customer.
   *
   * @param id The customer.
   * @param changes What changes.
   */
  async change(
    id: string,
    changes: {
      email?: string;
      first_name?: string | null;
      last_name?: string | null;
      phone?: string | null;
    },
  ): Promise<void> {
    const email = changes.email?.trim().toLowerCase();
    if (email?.endsWith(ERASED)) throw invalid("This address is reserved");
    try {
      const { numUpdatedRows } = await this.deps.db
        .updateTable("customer")
        .set({ ...changes, ...(email && { email }), updated_at: new Date() })
        .where("id", "=", id)
        .where("deleted_at", "is", null)
        .executeTakeFirst();
      if (!numUpdatedRows) throw notFound("Unknown customer");
    } catch (error) {
      if (isDuplicate(error)) throw conflict("Another customer has this email");
      throw error;
    }
  }

  /** @param id A customer. @returns Their last orders. */
  async #orders(id: string): Promise<AccountOrder[]> {
    const { db } = this.deps;
    const orders = await db
      .selectFrom("order")
      .select(["id", "number", "created_at", "status", "total", "currency_code"])
      .where("customer_id", "=", id)
      .orderBy("created_at", "desc")
      .limit(MAX_ORDERS)
      .execute();
    const lines = await db
      .selectFrom("order_line")
      .select(["order_id", "title", "quantity", "variant_id"])
      .where("order_id", "=", anyOf(orders.map((order) => order.id)))
      .orderBy("position")
      .execute();
    const byOrder = Map.groupBy(lines, ({ order_id }) => order_id);
    return orders.map((order) => ({
      id: order.id,
      number: order.number,
      created_at: order.created_at.toISOString(),
      is_cancelled: order.status === "CANCELLED",
      total: order.total,
      currency: order.currency_code,
      items: (byOrder.get(order.id) ?? []).map(({ title, quantity, variant_id }) => ({
        title,
        quantity,
        variant_id,
      })),
    }));
  }

  /** @param db The transaction. @param id A customer who leaves. Their orders keep what the law asks for. */
  async close(db: Db, id: string): Promise<void> {
    const now = new Date();
    await db
      .updateTable("customer_address")
      .set({ deleted_at: now, is_default: false })
      .where("customer_id", "=", id)
      .where("deleted_at", "is", null)
      .execute();
    await db
      .updateTable("customer")
      .set({ deleted_at: now, has_account: false, marketing_opt_in: false, updated_at: now })
      .where("id", "=", id)
      .execute();
  }

  /** @param db The transaction. @param ids Customers whose rows stay, for their orders, but name nobody. */
  async anonymize(db: Db, ids: readonly string[]): Promise<void> {
    const now = new Date();
    const nobody = { phone: null, marketing_opt_in: null, marketing_opted_at: null };
    await db
      .updateTable("customer_address")
      .set({ first_name: "", last_name: "", company: null, address_1: "", address_2: null })
      .set({ postal_code: "", city: "", province: null, phone: null })
      .set({ is_default: false, deleted_at: now, updated_at: now })
      .where("customer_id", "=", anyOf(ids))
      .execute();
    await db
      .updateTable("customer")
      .set({ ...nobody, first_name: null, last_name: null, subject_id: null, has_account: false })
      .set({ email: sql<string>`lower(id) || ${ERASED}`, deleted_at: now, updated_at: now })
      .where("id", "=", anyOf(ids))
      .execute();
  }

  /**
   * Delete the people who bought without an account, have no order left and accepted no offers.
   *
   * @param db The transaction that deletes their orders.
   * @param ids Who may be one of them.
   */
  async forgetGuests(db: Db, ids: readonly string[]): Promise<void> {
    await db
      .deleteFrom("customer")
      .where("id", "=", anyOf(ids))
      .where("has_account", "=", false)
      .where(({ not, exists, selectFrom }) =>
        not(exists(selectFrom("order").select("id").whereRef("customer_id", "=", "customer.id"))),
      )
      .where(sql<boolean>`marketing_opt_in is not true`)
      .execute();
  }
}

/** @param row An address. @returns It, as the pages show it. */
function savedAddress(row: CustomerAddressRecord): SavedAddress {
  return {
    id: row.id,
    first_name: row.first_name ?? "",
    last_name: row.last_name ?? "",
    address_1: row.address_1,
    address_2: row.address_2 ?? "",
    postal_code: row.postal_code,
    city: row.city,
    country_code: row.country_code,
    phone: row.phone ?? "",
    is_default_shipping: row.is_default,
  };
}

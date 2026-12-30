import { randomUUID } from "node:crypto";
import type { StoreFileInputOf, StoreFileOf } from "../platform/store-file.js";
import { sql } from "kysely";
import { syncProfile } from "../marketing/index.js";
import type { Address } from "../platform/address.js";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db } from "../platform/database.js";
import { newId } from "../platform/ids.js";
import type { Queue } from "../platform/queue.js";
import { ERASED } from "../platform/subject.js";
import type { Privacy } from "../privacy/index.js";
import type { Customers } from "./customers.js";

type FileCustomer = StoreFileOf<"account">["customers"][number];
type FileAddress = FileCustomer["addresses"][number];

const LOT = 200;

/**
 * Read the customers.
 *
 * @param db The database.
 * @returns The customers, by email.
 */
export async function exportCustomers(
  db: Db,
): Promise<NonNullable<StoreFileInputOf<"account">["customers"]>> {
  const [customers, addresses] = await Promise.all([
    db
      .selectFrom("customer")
      .selectAll()
      .where("deleted_at", "is", null)
      .where("email", "not like", `%${ERASED}`)
      .orderBy("email")
      .execute(),
    db
      .selectFrom("customer_address")
      .selectAll()
      .where("deleted_at", "is", null)
      .orderBy("created_at")
      .orderBy("id")
      .execute(),
  ]);
  const own = Map.groupBy(addresses, ({ customer_id }) => customer_id);
  return customers.map((customer) => ({
    email: customer.email,
    firstName: customer.first_name ?? "",
    lastName: customer.last_name ?? "",
    phone: customer.phone ?? "",
    ...(customer.locale && { locale: customer.locale }),
    ...(customer.marketing_opt_in && {
      marketing: {
        ...(customer.marketing_opted_at && {
          agreedAt: customer.marketing_opted_at.toISOString(),
        }),
        ...(customer.marketing_policy_version && {
          policyVersion: customer.marketing_policy_version,
        }),
      },
    }),
    addresses: (own.get(customer.id) ?? []).map((address) => ({
      ...{ firstName: address.first_name, lastName: address.last_name },
      company: address.company ?? "",
      address1: address.address_1,
      address2: address.address_2 ?? "",
      ...{ postalCode: address.postal_code, city: address.city },
      province: address.province ?? "",
      country: address.country_code,
      phone: address.phone ?? "",
      isDefault: address.is_default,
    })),
  }));
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "sendAll">;
  customers: Pick<Customers, "keepAddress">;
  privacy: Pick<Privacy, "erased">;
}

/**
 * Loads the customers of a file. Nobody needs a password: a customer gets an account by signing in
 * with a link sent to their email, and finds there what was imported.
 */
export class CustomersImport {
  /** @param deps The database and those who asked to be erased. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Import customers. The marketing choice of one that the store knows already is never changed:
   * they may have unsubscribed since the file was written.
   *
   * @param people The customers.
   * @param leftOut Receives how many were left out.
   * @returns How many were created and updated.
   */
  async run(
    people: readonly FileCustomer[],
    leftOut: string[],
  ): Promise<{ created: number; updated: number }> {
    const count = { created: 0, updated: 0 };
    let erased = 0;
    for (let start = 0; start < people.length; start += LOT) {
      const lot = people.slice(start, start + LOT);
      const isErased = await this.deps.privacy.erased(lot.map(({ email }) => email));
      await this.deps.changes.run(async (db) => {
        const emails = anyOf(lot.map(({ email }) => email));
        const rows = await db
          .selectFrom("customer")
          .select(["id", "email"])
          .where("email", "=", emails)
          .where("deleted_at", "is", null)
          .forUpdate()
          .execute();
        const known = new Map(rows.map(({ id, email }) => [email, id]));
        const added = lot.filter(({ email }) => !known.has(email) && !isErased.has(email));
        const updated = lot.filter(({ email }) => known.has(email));
        await this.#create(db, added);
        for (const person of updated) await this.#update(db, known.get(person.email)!, person);
        count.created += added.length;
        count.updated += updated.length;
        erased += lot.length - added.length - updated.length;
      });
    }
    if (erased > 0) leftOut.push(`${erased} customers asked this store to erase their data`);
    return count;
  }

  /** Write down people that the store does not know. */
  async #create(db: Db, people: readonly FileCustomer[]): Promise<void> {
    if (people.length === 0) return;
    const rows = people.map((person) => ({ id: newId("cus"), person }));
    await db
      .insertInto("customer")
      .values(
        rows.map(({ id, person: { email, marketing, ...person } }) => ({
          ...{ id, email, locale: person.locale ?? null, phone: person.phone || null },
          ...{ first_name: person.firstName || null, last_name: person.lastName || null },
          subject_id: randomUUID(),
          ...(marketing && {
            marketing_opt_in: true,
            marketing_opted_at: marketing.agreedAt ? new Date(marketing.agreedAt) : null,
            marketing_policy_version: marketing.policyVersion ?? null,
          }),
        })),
      )
      .execute();
    const addresses = rows.flatMap(({ id, person }) => {
      const chosen = person.addresses.findIndex(({ isDefault }) => isDefault);
      return person.addresses.map((address, index) => ({
        ...{ id: newId("addr"), customer_id: id, ...rowOf(address) },
        // One of them at most, and the first one when the file names none.
        is_default: index === Math.max(chosen, 0),
      }));
    });
    if (addresses.length > 0) await db.insertInto("customer_address").values(addresses).execute();
    const subscribers = rows.filter(({ person }) => person.marketing);
    await this.deps.queue.sendAll(
      db,
      syncProfile,
      subscribers.map(({ id }) => ({ customer_id: id, is_choice: true })),
    );
  }

  /** Update what the file says of a customer, and add the addresses that they do not have. */
  async #update(db: Db, id: string, person: FileCustomer): Promise<void> {
    await db
      .updateTable("customer")
      .set({
        ...(person.firstName && { first_name: person.firstName }),
        ...(person.lastName && { last_name: person.lastName }),
        ...(person.phone && { phone: person.phone }),
        ...(person.locale && { locale: person.locale }),
        updated_at: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    for (const address of person.addresses) {
      await this.deps.customers.keepAddress(db, id, rowOf(address));
    }
  }
}

/** @param address An address of a file. @returns It, as the store keeps it. */
function rowOf(address: FileAddress): Address {
  return {
    ...{ first_name: address.firstName, last_name: address.lastName },
    company: address.company || null,
    address_1: address.address1,
    address_2: address.address2 || null,
    ...{ postal_code: address.postalCode, city: address.city },
    province: address.province || null,
    country_code: address.country,
    phone: address.phone || null,
  };
}

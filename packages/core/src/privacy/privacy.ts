import type { MarketingGateway, StoreConfig } from "@moduler/contracts";
import type { ActivityLog } from "../accounts/index.js";
import type { Carts } from "../cart/index.js";
import type { CustomerRemoval, Customers } from "../customers/index.js";
import type { Emails } from "../emails/index.js";
import type { Events } from "../events/index.js";
import type { Hooks, Person } from "../kernel/index.js";
import type { Orders } from "../orders/index.js";
import type { Changes } from "../platform/changes.js";
import { hashEmail } from "../platform/crypto.js";
import { anyOf, type Db } from "../platform/database.js";
import { newId } from "../platform/ids.js";
import type { SignedLinks } from "../platform/links.js";
import type { Consents } from "./consents.js";

type PrivacyRequestKind = "EXPORT" | "ERASE";

interface Dependencies {
  db: Db;
  changes: Changes;
  marketing: Pick<MarketingGateway, "erase">;
  emails: Pick<Emails, "send" | "forget">;
  links: Pick<SignedLinks, "link" | "verify">;
  consents: Pick<Consents, "forget">;
  customers: Pick<Customers, "anonymize">;
  removal: Pick<CustomerRemoval, "stopCharges">;
  carts: Pick<Carts, "forget">;
  orders: Pick<Orders, "forgetVisits">;
  events: Pick<Events, "forget">;
  hooks: Pick<Hooks, "call">;
  logs: Pick<ActivityLog, "signInsOf" | "forget">;
  config: Pick<StoreConfig, "identity" | "links">;
  signingSecret: string;
}

/** Gives people what the store knows about them, and erases it when they ask. */
export class Privacy {
  /** @param deps What holds personal data. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Write down what someone asks, and send them a link to confirm it. The answer never tells
   * whether the store knows them.
   *
   * @param email Their address.
   * @param kind What they ask for.
   * @param locale The language of the email.
   */
  async request(email: string, kind: PrivacyRequestKind, locale: string): Promise<void> {
    const { changes, emails, links, signingSecret, config } = this.deps;
    const address = email.trim().toLowerCase();
    const id = newId("privacy");
    const { privacyRequestDays } = config.links;
    await changes.run(async (db) => {
      await db
        .insertInto("privacy_request")
        .values({
          ...{ id, kind, requested_at: new Date() },
          email_hash: hashEmail(address, signingSecret),
        })
        .execute();
      await emails.send(db, {
        template: "privacy_confirm",
        to: address,
        locale,
        idempotencyKey: `privacy:${id}`,
        data: {
          store_name: config.identity.name,
          kind,
          confirm_url: links.link(
            locale,
            "privacy-request",
            "privacy-request",
            `${id} ${address}`,
            privacyRequestDays,
          ),
        },
      });
    });
  }

  /**
   * Do what someone confirmed from the email.
   *
   * @param token The token of the link.
   * @returns What it was, and the data to download; null when the link is not valid.
   */
  async confirm(
    token: string,
  ): Promise<{ kind: PrivacyRequestKind; data: Record<string, unknown> | null } | null> {
    const { db, links } = this.deps;
    const [id, email] = links.verify("privacy-request", token)?.split(" ") ?? [];
    if (!id || !email) return null;
    const request = await db
      .selectFrom("privacy_request")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    if (!request) return null;
    const verified_at = request.verified_at ?? new Date();
    const data = request.kind === "EXPORT" ? await this.export(email) : null;
    if (request.kind === "ERASE" && !request.completed_at) await this.erase(email);
    await db
      .updateTable("privacy_request")
      .set({ verified_at, completed_at: new Date() })
      .where("id", "=", id)
      .execute();
    return { kind: request.kind, data };
  }

  /**
   * Gather everything that the store knows about someone.
   *
   * @param address Their email.
   * @returns The data, ready to be downloaded as JSON.
   */
  async export(address: string): Promise<Record<string, unknown>> {
    const { db, logs, hooks } = this.deps;
    const person = await this.#find(address);
    const { email, ...found } = person;
    const customers = anyOf(found.customerIds);
    const orders = anyOf(found.orderIds);
    const subjects = anyOf(found.subjectIds);
    const ofOrders = <Table extends "order_address" | "order_line" | "refund">(table: Table) =>
      db
        .selectFrom(table as "order_line")
        .selectAll()
        .where("order_id", "=", orders)
        .execute();
    const modules = await hooks.call("person.export", db, person);
    return {
      email,
      customers: await db.selectFrom("customer").selectAll().where("id", "=", customers).execute(),
      addresses: await db
        .selectFrom("customer_address")
        .selectAll()
        .where("customer_id", "=", customers)
        .execute(),
      orders: await db.selectFrom("order").selectAll().where("id", "=", orders).execute(),
      order_addresses: await ofOrders("order_address"),
      order_lines: await ofOrders("order_line"),
      refunds: await ofOrders("refund"),
      withdrawals: await db
        .selectFrom("withdrawal_statement")
        .selectAll()
        .where("order_id", "=", orders)
        .execute(),
      invoices: await db
        .selectFrom("invoice")
        .select(["number", "type", "issued_on", "order_id", "currency_code", "total", "content"])
        .where("order_id", "=", orders)
        .execute(),
      carts: await db
        .selectFrom("cart")
        .selectAll()
        .where("order_id", "is", null)
        .where((row) => row.or([row("email", "=", email), row("customer_id", "=", customers)]))
        .execute(),
      consents: await db
        .selectFrom("consent_record")
        .selectAll()
        .where((row) =>
          row.or([row("subject_id", "=", subjects), row("customer_id", "=", customers)]),
        )
        .execute(),
      events: await db
        .selectFrom("event_outbox")
        .selectAll()
        .where((row) =>
          row.or([row("subject_id", "=", subjects), row("customer_id", "=", customers)]),
        )
        .execute(),
      browsing: await db
        .selectFrom("browsing_event")
        .selectAll()
        .where("subject_id", "=", subjects)
        .execute(),
      emails: await db
        .selectFrom("email_log")
        .select(["template", "status", "created_at", "sent_at"])
        .where("recipient", "=", email)
        .execute(),
      sign_ins: await logs.signInsOf(email),
      ...Object.assign({}, ...modules.map(({ answer }) => answer)),
    };
  }

  /**
   * Erase what the store knows about someone. The orders, their invoices and their withdrawals
   * stay for as long as the law asks for.
   *
   * @param address Their email.
   */
  async erase(address: string): Promise<void> {
    const { changes, marketing, removal, hooks } = this.deps;
    const person = await this.#find(address);
    const { email, ...found } = person;
    // The other services first. If one does not answer, nothing is lost: it is all done again.
    await marketing.erase(email);
    for (const id of found.customerIds) await removal.stopCharges(id);
    await changes.run(async (db) => {
      // First, while the orders and the customer still say whose data it is.
      await hooks.call("person.erase", db, person);
      const { events, consents, emails, logs, carts, orders, customers } = this.deps;
      await events.forget(db, found);
      await consents.forget(db, found.customerIds);
      await emails.forget(email, db);
      await logs.forget(db, email);
      await carts.forget(db, { email, customerIds: found.customerIds });
      await orders.forgetVisits(db, found.orderIds);
      await customers.anonymize(db, found.customerIds);
    });
  }

  /**
   * Erase the data of someone who asked for it outside of the store, such as by letter. An import
   * then leaves them out, as it does for those who asked in the store.
   *
   * @param email Their address.
   */
  async eraseNow(email: string): Promise<void> {
    const { db, signingSecret } = this.deps;
    const requested_at = new Date();
    await this.erase(email);
    await db
      .insertInto("privacy_request")
      .values({
        ...{ id: newId("privacy"), kind: "ERASE", requested_at, verified_at: requested_at },
        ...{ completed_at: new Date(), email_hash: hashEmail(email, signingSecret) },
      })
      .execute();
  }

  /** @param emails Addresses that an import brings. @returns Those that asked to be erased. */
  async erased(emails: readonly string[]): Promise<Set<string>> {
    const { db, signingSecret } = this.deps;
    const byHash = new Map(emails.map((email) => [hashEmail(email, signingSecret), email]));
    const rows = await db
      .selectFrom("privacy_request")
      .select("email_hash")
      .where("email_hash", "=", anyOf([...byHash.keys()]))
      .where("kind", "=", "ERASE")
      .where("completed_at", "is not", null)
      .execute();
    return new Set(rows.map(({ email_hash }) => byHash.get(email_hash)!));
  }

  /** @param before Forget the requests that are older. */
  async purge(before: Date): Promise<void> {
    await this.deps.db.deleteFrom("privacy_request").where("requested_at", "<", before).execute();
  }

  /** @param address An email. @returns What belongs to it. */
  async #find(address: string): Promise<Person> {
    const { db } = this.deps;
    const email = address.trim().toLowerCase();
    // Also those who left the store: their row still has their name.
    const customers = await db
      .selectFrom("customer")
      .select(["id", "subject_id"])
      .where("email", "=", email)
      .execute();
    const customerIds = customers.map(({ id }) => id);
    const theirs = <Table extends "order" | "cart">(table: Table) =>
      db
        .selectFrom(table as "order")
        .select(["id", "subject_id"])
        .where((row) =>
          row.or([row("email", "=", email), row("customer_id", "=", anyOf(customerIds))]),
        )
        .execute();
    const [orders, carts] = await Promise.all([theirs("order"), theirs("cart")]);
    const orderIds = orders.map(({ id }) => id);
    return {
      ...{ email, customerIds, orderIds },
      subjectIds: [
        ...new Set(
          [...customers, ...orders, ...carts].flatMap(({ subject_id }) => subject_id ?? []),
        ),
      ],
    };
  }
}

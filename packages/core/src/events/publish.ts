import { randomUUID } from "node:crypto";
import {
  BROWSER_EVENTS,
  EVENT_SCHEMA_VERSION,
  type EventName,
  type EventProperties,
  type EventSchemas,
  parseEventProperties,
} from "@moduler/contracts";
import { sql } from "kysely";
import type { Changes } from "../platform/changes.js";
import { anyOf, type Db, json } from "../platform/database.js";
import { newId } from "../platform/ids.js";
import { defineJob, type Queue } from "../platform/queue.js";
import type { Sinks } from "./sinks.js";

/** Tries for about a day: a service that is down for a night loses nothing. */
export const deliverEvent = defineJob<{ id: string }>("deliver-event", { tries: 30 });

/** How long a browser may send the same event again. */
const REPEATS_MS = 3_600_000;

/** Something that happened. */
export interface EventInput<Name extends EventName = EventName> {
  name: Name;
  /** The pseudonymous id of the visitor or of the customer. */
  subjectId: string;
  customerId?: string | null;
  properties: EventProperties<Name>;
  occurredAt?: Date;
  /** The browser, for the tools that ask for it. */
  userAgent?: string | null;
  /** The same id makes a repeat count once. */
  eventId?: string;
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "sendAll">;
  sinks: Pick<Sinks, "namesFor">;
  /** The events that the store knows: its own, and those of its modules. */
  schemas: EventSchemas;
}

const isBrowsing = (name: EventName) => (BROWSER_EVENTS as readonly EventName[]).includes(name);

/** Writes down what happens to the customers and to the orders, and sends it to whoever listens. */
export class Events {
  /** @param deps The database, the jobs and who listens. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Publish an event.
   *
   * @param event What happened.
   * @param db The transaction of the change that it tells: both are kept, or neither.
   * @returns Its id, and whether it is new.
   */
  async publish<Name extends EventName>(
    event: EventInput<Name>,
    db?: Db,
  ): Promise<{ eventId: string; isNew: boolean }> {
    const eventId = event.eventId ?? randomUUID();
    const properties = parseEventProperties(event.name, event.properties, this.deps.schemas);
    const occurred_at = event.occurredAt ?? new Date();
    return this.deps.changes.run(async (transaction) => {
      const row = { id: eventId, name: event.name, subject_id: event.subjectId, occurred_at };
      if (isBrowsing(event.name)) {
        // Many, and forgotten soon: they have a table of their own.
        const { product_id = null } = properties as { product_id?: string };
        // The table is divided by day, so its key alone does not stop a repeat of the browser.
        const { numAffectedRows } = await sql`
          insert into browsing_event (id, name, subject_id, product_id, properties, occurred_at)
          select ${eventId}, ${event.name}, ${event.subjectId}, ${product_id},
            ${JSON.stringify(properties)}::jsonb, ${occurred_at}::timestamptz
          where not exists (
            select from browsing_event known where known.id = ${eventId}
              and known.occurred_at > ${new Date(occurred_at.getTime() - REPEATS_MS)}
          )`.execute(transaction);
        if (numAffectedRows !== 1n) return { eventId, isNew: false };
      }
      const targets = await this.#targetsOf(transaction, event.name);
      if (isBrowsing(event.name) && targets.length === 0) return { eventId, isNew: true };
      const { numInsertedOrUpdatedRows } = await transaction
        .insertInto("event_outbox")
        .values({
          ...row,
          schema_version: EVENT_SCHEMA_VERSION,
          customer_id: event.customerId ?? null,
          properties: json(properties),
          user_agent: event.userAgent ?? null,
        })
        .onConflict((conflict) => conflict.column("id").doNothing())
        .executeTakeFirst();
      if (numInsertedOrUpdatedRows !== 1n) return { eventId, isNew: false };
      if (targets.length > 0) {
        const deliveries = targets.map((target) => ({
          id: newId("evdel"),
          event_id: eventId,
          ...target,
        }));
        await transaction.insertInto("event_delivery").values(deliveries).execute();
        const jobs = deliveries.map(({ id }) => ({ id }));
        await this.deps.queue.sendAll(transaction, deliverEvent, jobs);
      }
      return { eventId, isNew: true };
    }, db);
  }

  /** @param db The transaction. @param name What happened. @returns Who hears of it. */
  async #targetsOf(db: Db, name: EventName) {
    const endpoints = await db
      .selectFrom("webhook_endpoint")
      .select("id")
      .where("is_active", "=", true)
      .where(sql<boolean>`${name} = any(event_types)`)
      .execute();
    return [
      ...this.deps.sinks.namesFor(name).map((sink) => ({ sink, endpoint_id: null })),
      ...endpoints.map(({ id }) => ({ sink: "webhook", endpoint_id: id })),
    ];
  }

  /** @param db The transaction that erases someone. @param person Whose events to delete. */
  async forget(
    db: Db,
    person: { subjectIds: readonly string[]; customerIds: readonly string[] },
  ): Promise<void> {
    const subjects = anyOf(person.subjectIds);
    await db.deleteFrom("browsing_event").where("subject_id", "=", subjects).execute();
    await db
      .deleteFrom("event_outbox")
      .where((row) =>
        row.or([
          row("subject_id", "=", subjects),
          row("customer_id", "=", anyOf(person.customerIds)),
        ]),
      )
      .execute();
  }

  /**
   * Delete what is old.
   *
   * @param before The events that are older go, unless one is still on its way to someone.
   * @param messagesBefore The same, for what other services sent.
   */
  async purge(before: Date, messagesBefore: Date): Promise<void> {
    const { db } = this.deps;
    await db
      .deleteFrom("event_outbox")
      .where("occurred_at", "<", before)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom("event_delivery")
              .select("id")
              .whereRef("event_id", "=", "event_outbox.id")
              .where("status", "=", "PENDING"),
          ),
        ),
      )
      .execute();
    await db.deleteFrom("inbound_webhook").where("received_at", "<", messagesBefore).execute();
  }
}

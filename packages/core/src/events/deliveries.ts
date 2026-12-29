import type { EventName, StoreConfig } from "@moduler/config";
import { sql } from "kysely";
import type { Alerts } from "../alerts/index.js";
import type { Changes } from "../platform/changes.js";
import type { Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import type { Queue } from "../platform/queue.js";
import { deliverEvent } from "./publish.js";
import type { Sinks } from "./sinks.js";

/** An event that a receiver did not take. The job tries again. */
class NotDeliveredError extends Error {
  override name = "NotDeliveredError";
}

interface Dependencies {
  db: Db;
  changes: Changes;
  queue: Pick<Queue, "send">;
  sinks: Pick<Sinks, "send">;
  alerts: Pick<Alerts, "raise">;
  config: Pick<StoreConfig, "security">;
}

/** Sends the events, one receiver at a time: one that is down does not hold the others back. */
export class Deliveries {
  /** @param deps The database, who receives and the alerts. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Send an event to a receiver.
   *
   * @param id The delivery.
   * @throws {Error} If the receiver did not take it, so that the job tries again.
   */
  async deliver(id: string): Promise<void> {
    const { db, sinks } = this.deps;
    const delivery = await db
      .selectFrom("event_delivery as delivery")
      .innerJoin("event_outbox as event", "event.id", "delivery.event_id")
      .leftJoin("webhook_endpoint as endpoint", "endpoint.id", "delivery.endpoint_id")
      .select(["delivery.sink", "delivery.endpoint_id", "event.id as event_id", "event.name"])
      .select(["event.schema_version", "event.occurred_at", "event.subject_id"])
      .select(["event.customer_id", "event.properties", "event.user_agent"])
      .select(["endpoint.url", "endpoint.purpose", "endpoint.secret_encrypted"])
      .select("endpoint.is_active")
      .where("delivery.id", "=", id)
      .where("delivery.status", "=", "PENDING")
      .executeTakeFirst();
    if (!delivery) return;
    const { endpoint_id, url, purpose, secret_encrypted } = delivery;
    // Sent to nobody any more: the webhook or the module was turned off since.
    if (endpoint_id && !delivery.is_active) return this.#end(id, "FAILED");
    const result = await sinks.send(
      delivery.sink,
      endpoint_id ? { url: url!, purpose: purpose!, secret_encrypted: secret_encrypted! } : null,
      {
        eventId: delivery.event_id,
        name: delivery.name as EventName,
        schemaVersion: delivery.schema_version,
        occurredAt: delivery.occurred_at,
        subjectId: delivery.subject_id,
        customerId: delivery.customer_id,
        properties: delivery.properties,
        userAgent: delivery.user_agent,
      },
    );
    if (!result) return this.#end(id, "FAILED");
    const code = "responseCode" in result ? (result.responseCode ?? null) : null;
    const isTaken = result.status !== "RETRY";
    await this.#end(id, isTaken ? result.status : "PENDING", code);
    if (endpoint_id && (result.status === "SENT" || !isTaken)) {
      await this.#count(endpoint_id, isTaken);
    }
    if (!isTaken) {
      throw new NotDeliveredError(`${delivery.sink} did not take ${delivery.name} (${code})`);
    }
  }

  /** @param id A delivery that failed for a day. The operators hear of it. */
  async giveUp(id: string): Promise<void> {
    const { db, alerts } = this.deps;
    await this.#end(id, "FAILED");
    const lost = await db
      .selectFrom("event_delivery as delivery")
      .innerJoin("event_outbox as event", "event.id", "delivery.event_id")
      .select(["delivery.sink", "event.name", "event.properties"])
      .where("delivery.id", "=", id)
      .executeTakeFirst();
    if (!lost) return;
    const { order_number } = lost.properties as { order_number?: number };
    const first = order_number ? `${lost.name} (order ${order_number})` : lost.name;
    await alerts.raise("eventsLost", { sink: lost.sink, count: 1, first });
  }

  /** @param id A delivery. It is sent again. */
  async resend(id: string): Promise<void> {
    const { changes, queue } = this.deps;
    await changes.run(async (db) => {
      const { numUpdatedRows } = await db
        .updateTable("event_delivery")
        .set({ status: "PENDING", attempts: 0 })
        .where("id", "=", id)
        .where("status", "!=", "PENDING")
        .executeTakeFirst();
      if (numUpdatedRows === 0n) throw notFound("Unknown delivery, or one that is on its way");
      await queue.send(db, deliverEvent, { id });
    });
  }

  /** @param endpointId A webhook. @returns Its last deliveries. */
  async list(endpointId: string, limit = 50) {
    return this.deps.db
      .selectFrom("event_delivery as delivery")
      .innerJoin("event_outbox as event", "event.id", "delivery.event_id")
      .select(["delivery.id", "event.name", "delivery.status", "delivery.attempts"])
      .select(["delivery.response_code", "delivery.sent_at", "delivery.created_at"])
      .where("delivery.endpoint_id", "=", endpointId)
      .orderBy("delivery.created_at", "desc")
      .limit(limit)
      .execute();
  }

  /** @param id A delivery. @param status Where it is now. @param code What the receiver answered. */
  async #end(
    id: string,
    status: "PENDING" | "SENT" | "SKIPPED_NO_CONSENT" | "SKIPPED_NO_EMAIL" | "FAILED",
    code: number | null = null,
  ): Promise<void> {
    await this.deps.db
      .updateTable("event_delivery")
      .set({
        status,
        attempts: sql`attempts + 1`,
        response_code: code,
        ...(status === "SENT" && { sent_at: new Date() }),
      })
      .where("id", "=", id)
      .execute();
  }

  /** @param endpointId A webhook. @param isTaken Whether it took the event. After many refusals in a row, it is turned off. */
  async #count(endpointId: string, isTaken: boolean): Promise<void> {
    const { db, alerts, config } = this.deps;
    const { webhookMaxFailures } = config.security;
    if (isTaken) {
      await db
        .updateTable("webhook_endpoint")
        .set({ consecutive_failures: 0 })
        .where("id", "=", endpointId)
        .where("consecutive_failures", ">", 0)
        .execute();
      return;
    }
    const { rows } = await sql<{ is_just_off: boolean }>`
      update webhook_endpoint set
        consecutive_failures = consecutive_failures + 1,
        is_active = consecutive_failures + 1 < ${webhookMaxFailures}
      where id = ${endpointId} and is_active
      returning not is_active as is_just_off`.execute(db);
    if (rows[0]?.is_just_off) await alerts.raise("webhookDisabled", { id: endpointId });
  }
}

import { FULFILMENT_STAGES, type FulfilmentStage, type StoreConfig } from "@moduler/contracts";
import type { Selectable } from "kysely";
import type { Events } from "../events/index.js";
import type { Hooks, Kinds } from "../kernel/index.js";
import type { Db } from "../platform/database.js";
import { notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { stableUuid } from "../platform/subject.js";
import { stageEventId } from "./event-ids.js";
import type { OrderLineRecord, WholeOrder } from "./orders.js";
import type { FulfilmentEventTable, FulfilmentTable } from "./tables.js";
import { withdrawalEnd } from "./withdrawal-period.js";

/** The steps that a part of an order goes through, from its payment to its customer. */
const STEPS = FULFILMENT_STAGES.filter((stage) => stage !== "CANCELLED");

/** The part of an order that one module takes care of. */
export type FulfilmentRecord = Selectable<FulfilmentTable> & {
  /** The steps, the first one first. */
  events: Selectable<FulfilmentEventTable>[];
};

/** A step that a part of an order reaches. */
export interface Step {
  /** The module that takes care of the part. */
  kind: string;
  stage: FulfilmentStage;
  /** `store`, `operator`, or what the module says of who told it. */
  source: string;
  operatorId?: string | null;
  /** The words of a service for this step. */
  note?: string | null;
  at?: Date;
}

/** Where an order is, with the date of each step. */
export interface Progress {
  stage: FulfilmentStage | null;
  reached: ReadonlyMap<FulfilmentStage, Date>;
  deliveredAt: Date | null;
}

interface Dependencies {
  db: Db;
  kinds: Pick<Kinds, "about">;
  events: Pick<Events, "publish">;
  hooks: Pick<Hooks, "call">;
  config: Pick<StoreConfig, "returns" | "identity">;
}

/** @param stage Where an order is. @returns Whether it has left, or is already with its customer. */
export const hasLeft = (stage: FulfilmentStage | null): boolean =>
  stage === "SHIPPED" || stage === "DELIVERED";

/**
 * Where the orders are. An order has one part per kind of product: a module moves its part, and the
 * core tells everyone.
 */
export class Fulfilments {
  /** @param deps The database, and who hears of a step. */
  constructor(private readonly deps: Dependencies) {}

  /** @param db The transaction that places an order. @param order The order. */
  async open(db: Db, order: Pick<WholeOrder, "id" | "lines">): Promise<void> {
    const kinds = [...new Set(order.lines.map(({ kind }) => kind))];
    await db
      .insertInto("fulfilment")
      .values(kinds.map((kind) => ({ id: newId("ful"), order_id: order.id, kind })))
      .execute();
  }

  /** @param orderId An order. @param db A transaction, if there is one. @returns Its parts, with their steps. */
  async of(orderId: string, db: Db = this.deps.db): Promise<FulfilmentRecord[]> {
    const rows = await db
      .selectFrom("fulfilment")
      .leftJoin("fulfilment_event as event", "event.fulfilment_id", "fulfilment.id")
      .selectAll("fulfilment")
      .select(["event.id as event_id", "event.stage as reached", "event.source", "event.note"])
      .select(["event.recorded_by", "event.occurred_at"])
      .where("fulfilment.order_id", "=", orderId)
      .orderBy("event.occurred_at")
      .execute();
    const parts = new Map<string, FulfilmentRecord>();
    for (const { event_id, reached, source, note, recorded_by, occurred_at, ...row } of rows) {
      const part = parts.get(row.id) ?? { ...row, events: [] };
      parts.set(row.id, part);
      if (!event_id) continue;
      part.events.push({
        ...{ id: event_id, fulfilment_id: row.id, stage: reached!, source: source!, note },
        ...{ recorded_by, occurred_at: occurred_at! },
      });
    }
    return [...parts.values()];
  }

  /**
   * Move a part of an order to a step, and tell everyone. All of it is kept, or nothing.
   *
   * @param db The transaction of the module.
   * @param order The order, whole.
   * @param step What it reaches.
   */
  async reach(
    db: Db,
    order: WholeOrder,
    { kind, stage, source, operatorId = null, note = null, at = new Date() }: Step,
  ): Promise<void> {
    const parts = await this.of(order.id, db);
    const part = parts.find((one) => one.kind === kind);
    if (!part) throw notFound(`The order has no ${kind} product`);
    await db
      .insertInto("fulfilment_event")
      .values({
        ...{ id: newId("step"), fulfilment_id: part.id, stage, source, note },
        ...{ recorded_by: operatorId, occurred_at: at },
      })
      .execute();
    await db
      .updateTable("fulfilment")
      .set({ stage, updated_at: new Date() })
      .where("id", "=", part.id)
      .execute();
    const others = parts.filter((one) => one.id !== part.id);
    // The customer hears of a cancellation once, when nothing is left of the order.
    const isLast = others.every((one) => one.stage === "CANCELLED");
    if (stage === "CANCELLED" && !isLast) return;
    const about = { subjectId: order.subject_id, customerId: order.customer_id, occurredAt: at };
    const properties = { order_id: order.id, order_number: order.number };
    // An operator may have moved the order back: the same step is then another event.
    const timesBefore = part.events.filter((event) => event.stage === stage).length;
    // An order with one kind of product is by far the most common: its events name no kind.
    const name = parts.length > 1 && stage !== "CANCELLED" ? `${order.id}:${kind}` : order.id;
    await this.deps.events.publish(
      {
        ...{ ...about, name: "order.stage_changed" as const },
        eventId: stageEventId(name, stage, timesBefore),
        properties: { ...properties, stage },
      },
      db,
    );
    if (stage === "SHIPPED") {
      await this.deps.events.publish(
        {
          ...{ ...about, name: "order.shipped" as const, properties },
          eventId: stableUuid(`order.shipped:${name}`),
        },
        db,
      );
    }
    if (stage !== "DELIVERED") return;
    if (others.some((one) => one.stage !== "DELIVERED" && one.stage !== "CANCELLED")) return;
    const product_ids = [...new Set(order.lines.flatMap(({ product_id }) => product_id ?? []))];
    await this.deps.events.publish(
      {
        ...{ ...about, name: "order.delivered" as const },
        eventId: stableUuid(`order.delivered:${order.id}`),
        properties: { ...properties, product_ids },
      },
      db,
    );
    const ends = parts.map((one) => this.#endOf(order, one.kind, at) ?? at);
    const withdrawalEnds = new Date(Math.max(...ends.map((end) => end.getTime())));
    await this.deps.hooks.call("order.delivered", db, { order, at, withdrawalEnds });
  }

  /**
   * Put the parts of an order together: it is where its slowest part is.
   *
   * @param parts The parts.
   * @returns Where the order is, for its customer.
   */
  progress(parts: readonly FulfilmentRecord[]): Progress {
    const open = parts.filter(({ stage }) => stage !== "CANCELLED");
    const isCancelled = parts.length > 0 && open.length === 0;
    const known = isCancelled ? parts : open;
    const ranks = open.map(({ stage }) => (stage ? STEPS.indexOf(stage as never) : -1));
    const last = isCancelled || open.length === 0 ? -1 : Math.min(...ranks);
    const reached = new Map<FulfilmentStage, Date>();
    for (const step of isCancelled ? FULFILMENT_STAGES : STEPS.slice(0, last + 1)) {
      const dates = known.flatMap(({ events }) => {
        const at = events.findLast(({ stage }) => stage === step)?.occurred_at;
        return at ? [at.getTime()] : [];
      });
      if (dates.length > 0) reached.set(step, new Date(Math.max(...dates)));
    }
    const stage = isCancelled ? "CANCELLED" : (STEPS[last] ?? null);
    return { stage, reached, deliveredAt: reached.get("DELIVERED") ?? null };
  }

  /**
   * List what a customer can still withdraw from. Each kind of product has its own rule.
   *
   * @param order The order.
   * @param parts Its parts.
   * @param now The current time.
   * @returns The lines.
   */
  withdrawable(
    order: Pick<WholeOrder, "status" | "created_at" | "lines">,
    parts: readonly FulfilmentRecord[],
    now = new Date(),
  ): OrderLineRecord[] {
    if (order.status === "CANCELLED") return [];
    const open = parts.filter((part) => {
      if (part.stage === "CANCELLED") return false;
      const end = this.#endOf(order, part.kind, this.progress([part]).deliveredAt);
      return end === null || now < end;
    });
    return order.lines.filter(({ kind }) => open.some((part) => part.kind === kind));
  }

  /**
   * @param order The order.
   * @param kind A kind of product that it holds.
   * @param deliveredAt When it was delivered, or null.
   * @returns When a customer can no longer withdraw; null while the period has not started.
   */
  #endOf({ created_at }: { created_at: Date }, kind: string, deliveredAt: Date | null) {
    const { kinds, config } = this.deps;
    // Without its module nobody knows better: the rule of the law is the one of a delivery.
    const rule = kinds.about(kind)?.withdrawal ?? "delivery";
    if (rule === "never") return new Date(0);
    const from = rule === "order" ? created_at : deliveredAt;
    return from && withdrawalEnd(from, config.returns.windowDays, config.identity.timeZone);
  }
}

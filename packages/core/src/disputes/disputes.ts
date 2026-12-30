import type { DisputeReport, StoreConfig } from "@moduler/contracts";
import type { Selectable } from "kysely";
import type { Alerts } from "../alerts/index.js";
import type { Hooks } from "../kernel/index.js";
import type { OrderChanges } from "../orders/index.js";
import type { PaymentAdapters, Payments } from "../payments/index.js";
import type { Changes } from "../platform/changes.js";
import { type Db, lockKey } from "../platform/database.js";
import { notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import { moneyText } from "../platform/money.js";
import type { PaymentDisputeTable } from "./tables.js";

export type DisputeRecord = Selectable<PaymentDisputeTable>;
type DisputeStatus = DisputeRecord["status"];

const REMINDER_DAYS = 3;
const DAY_MS = 86_400_000;
const isClosed = (status: DisputeStatus): status is "WON" | "LOST" =>
  status === "WON" || status === "LOST";

interface Dependencies {
  db: Db;
  changes: Changes;
  payments: Pick<Payments, "byRef">;
  adapters: Pick<PaymentAdapters, "find" | "list">;
  hooks: Pick<Hooks, "call">;
  orderChanges: Pick<OrderChanges, "takeBack">;
  alerts: Pick<Alerts, "raise">;
  config: Pick<StoreConfig, "defaultLocale">;
}

/**
 * The payments that customers contest at their bank. The store answers in the portal of the
 * provider; it is told here what to answer, until when, and what it lost.
 */
export class Disputes {
  /** @param deps The payments and what a dispute changes. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Write down what a provider says of a dispute. An older message changes nothing.
   *
   * @param db The transaction that reads the message.
   * @param provider The payment module.
   * @param report What it says.
   */
  async report(db: Db, provider: string, report: DisputeReport): Promise<void> {
    const { ref: provider_ref, status } = report;
    await lockKey(db, `dispute:${provider}:${provider_ref}`);
    const known = await db
      .selectFrom("payment_dispute")
      .selectAll()
      .where("provider", "=", provider)
      .where("provider_ref", "=", provider_ref)
      .executeTakeFirst();
    if (known && known.reported_at > report.reportedAt) return;
    const payment = report.paymentRef
      ? await this.deps.payments.byRef(provider, report.paymentRef, db)
      : null;
    const values = {
      ...{ amount: report.amount, currency_code: report.currencyCode, reason: report.reason },
      ...{ status, due_by: report.dueBy ?? known?.due_by ?? null, reported_at: report.reportedAt },
      closed_at: isClosed(status) ? (known?.closed_at ?? report.reportedAt) : null,
      ...(payment && { payment_id: payment.id, order_id: payment.order_id }),
    };
    const dispute = known
      ? await db
          .updateTable("payment_dispute")
          .set(values)
          .where("id", "=", known.id)
          .returningAll()
          .executeTakeFirstOrThrow()
      : await db
          .insertInto("payment_dispute")
          .values({
            ...{ id: newId("disp"), provider, provider_ref, opened_at: report.openedAt },
            ...values,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
    await this.#settle(db, dispute);
    if (dispute.status === known?.status) return;
    if (isClosed(dispute.status)) {
      await this.#alert(db, dispute.status === "WON" ? "disputeWon" : "disputeLost", dispute);
    } else if (dispute.status === "OPEN" || !known) {
      await this.#alert(db, "disputeOpened", dispute);
    }
  }

  /**
   * Write down the end of a dispute that the provider does not tell.
   *
   * @param id The dispute.
   * @param status Its result.
   * @param operatorId Who says so.
   */
  async close(id: string, status: "WON" | "LOST", operatorId: string): Promise<void> {
    await this.deps.changes.run(async (db) => {
      const dispute = await db
        .selectFrom("payment_dispute")
        .selectAll()
        .where("id", "=", id)
        .forUpdate()
        .executeTakeFirst();
      if (!dispute) throw notFound("Unknown dispute");
      if (isClosed(dispute.status)) throw notAllowed("This dispute already has a result");
      const closed = await db
        .updateTable("payment_dispute")
        .set({ status, closed_at: new Date(), closed_by: operatorId })
        .where("id", "=", id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await this.#settle(db, closed);
    });
  }

  /** @param now The moment. Reminds the operators of the disputes that have to be answered soon. */
  async remind(now: Date = new Date()): Promise<void> {
    const { db } = this.deps;
    const due = await db
      .selectFrom("payment_dispute")
      .selectAll()
      .where("status", "=", "OPEN")
      .where("due_by", ">=", now)
      .where("due_by", "<=", new Date(now.getTime() + REMINDER_DAYS * DAY_MS))
      .execute();
    for (const dispute of due) await this.#alert(db, "disputeDue", dispute);
  }

  /**
   * List the disputes for the admin.
   *
   * @param search Those of an order, or only the ones that are open.
   * @returns The disputes, and how many there are.
   */
  async list(search: { order_id?: string; open: boolean; limit: number; offset: number }) {
    const { db, adapters } = this.deps;
    const titles = new Map(adapters.list().map(({ definition: { name, title } }) => [name, title]));
    const found = db
      .selectFrom("payment_dispute as dispute")
      .leftJoin("order", "order.id", "dispute.order_id")
      .$if(search.order_id !== undefined, (query) =>
        query.where("dispute.order_id", "=", search.order_id!),
      )
      .$if(search.open, (query) => query.where("dispute.status", "in", ["OPEN", "UNDER_REVIEW"]));
    const [rows, total] = await Promise.all([
      found
        .selectAll("dispute")
        .select("order.number as order_number")
        .$if(search.open, (query) => query.orderBy("dispute.due_by"))
        .orderBy("dispute.opened_at", "desc")
        .limit(search.limit)
        .offset(search.offset)
        .execute(),
      found.select((select) => select.fn.countAll<number>().as("count")).executeTakeFirstOrThrow(),
    ]);
    const disputes = rows.map(({ provider, provider_ref, order_number, ...row }) => ({
      ...{ id: row.id, provider: titles.get(provider) ?? provider, reference: provider_ref },
      ...{ order_id: row.order_id, order_number, amount: row.amount },
      ...{ currency_code: row.currency_code, reason: row.reason, status: row.status },
      ...{ due_by: row.due_by, opened_at: row.opened_at, closed_at: row.closed_at },
      url: adapters.find(provider)?.disputeUrl?.(provider_ref) ?? null,
    }));
    return { disputes, count: Number(total.count) };
  }

  /** @param db The transaction. @param dispute A dispute that has just changed. */
  async #settle(db: Db, { order_id, id, amount, status }: DisputeRecord): Promise<void> {
    if (!order_id) return;
    const { hooks, orderChanges } = this.deps;
    // What is lost is told first, so that a commission is never released at its full amount.
    if (status === "LOST") await orderChanges.takeBack(db, order_id, id, amount);
    const open = await db
      .selectFrom("payment_dispute")
      .select("id")
      .where("order_id", "=", order_id)
      .where("status", "in", ["OPEN", "UNDER_REVIEW"])
      .limit(1)
      .executeTakeFirst();
    await hooks.call("order.disputed", db, { orderId: order_id, isOpen: open !== undefined });
  }

  /** @param db The transaction. @param name What happened. @param dispute The dispute. */
  async #alert(
    db: Db,
    name: "disputeOpened" | "disputeDue" | "disputeWon" | "disputeLost",
    dispute: DisputeRecord,
  ): Promise<void> {
    const { alerts, config } = this.deps;
    const order = dispute.order_id
      ? await db
          .selectFrom("order")
          .select("number")
          .where("id", "=", dispute.order_id)
          .executeTakeFirst()
      : undefined;
    const values = {
      number: order?.number ?? "–",
      reference: dispute.provider_ref,
      amount: moneyText(dispute.amount, dispute.currency_code, config.defaultLocale),
      // In UTC like the dashboards of the providers, with the hour: an answer an hour late is lost.
      date: dispute.due_by
        ? `${dispute.due_by.toISOString().slice(0, 16).replace("T", " ")} UTC`
        : "–",
    };
    await alerts.raise(name, values, db);
  }
}

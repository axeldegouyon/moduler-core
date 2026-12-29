import type { WithdrawalForm } from "@moduler/config/shop";
import type { Alerts } from "../alerts/index.js";
import type { Events } from "../events/index.js";
import type { Changes } from "../platform/changes.js";
import { type Db, lockKey } from "../platform/database.js";
import { notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { SignedLinks } from "../platform/links.js";
import { stableUuid } from "../platform/subject.js";
import { hasLeft } from "../supply/index.js";
import type { LineQuantity, OrderChanges } from "./changes.js";
import type { Orders, WholeOrder } from "./orders.js";
import type { OrderStatusPage } from "./status.js";

/** What a customer declares. */
export interface WithdrawalRequest {
  customerName: string;
  confirmationEmail: string;
  /** What they send back; the whole order by default. */
  items?: readonly LineQuantity[];
}

interface Dependencies {
  db: Db;
  changes: Changes;
  orders: Pick<Orders, "read">;
  orderChanges: Pick<OrderChanges, "cancel" | "requestReturn">;
  status: Pick<OrderStatusPage, "progress" | "canWithdraw">;
  links: Pick<SignedLinks, "verify">;
  events: Pick<Events, "publish">;
  alerts: Pick<Alerts, "raise">;
  logger: { error(message: unknown, context?: object): void };
}

/** The customers who withdraw from a contract. Their statement is a proof: it is kept as it came. */
export class Withdrawals {
  /** @param deps The orders and what follows a withdrawal. */
  constructor(private readonly deps: Dependencies) {}

  /** @param token A link. @returns What the form shows, without its token; null when the link is not valid. */
  async open(token: string): Promise<Omit<WithdrawalForm, "token"> | null> {
    const { status } = this.deps;
    const order = await this.#find(token);
    if (!order) return null;
    return {
      order_number: order.number,
      open: status.canWithdraw(order, await status.progress(order.id)),
      items: order.lines.map(({ id, title, quantity }) => ({ id, title, quantity })),
    };
  }

  /**
   * Write a withdrawal down, then cancel the order or open its return.
   *
   * @param token The link of the form.
   * @param request What the customer declares.
   * @returns When it was received; null when the link is not valid.
   * @throws {StoreError} If the period has ended, or if they withdraw from more than they bought.
   */
  async submit(token: string, request: WithdrawalRequest): Promise<Date | null> {
    const { changes, status, events } = this.deps;
    const order = await this.#find(token);
    if (!order) return null;
    const progress = await status.progress(order.id);
    if (!status.canWithdraw(order, progress)) throw notAllowed("The withdrawal period has ended");
    const items = request.items?.length
      ? request.items
      : order.lines.map(({ id, quantity }) => ({ id, quantity }));
    const id = newId("wdraw");
    const submitted_at = new Date();
    await changes.run(async (db) => {
      await lockKey(db, `withdrawal:${order.id}`);
      await this.#assertBought(db, order, items);
      await db
        .insertInto("withdrawal_statement")
        .values({
          ...{ id, order_id: order.id, submitted_at },
          customer_name: request.customerName,
          confirmation_email: request.confirmationEmail,
        })
        .execute();
      await db
        .insertInto("withdrawal_statement_line")
        .values(
          items.map((item) => ({
            ...{ withdrawal_statement_id: id, order_line_id: item.id, quantity: item.quantity },
          })),
        )
        .execute();
    });
    await this.#settle(order, items, id, hasLeft(progress.stage));
    // After the return was opened: the email that acknowledges the statement tells how to send it.
    await events.publish({
      name: "order.withdrawn",
      eventId: stableUuid(`order.withdrawn:${id}`),
      ...{ subjectId: order.subject_id, customerId: order.customer_id },
      properties: { order_id: order.id, order_number: order.number, withdrawal_id: id },
    });
    return submitted_at;
  }

  /** @param db The transaction. @param order The order. @param items What the customer withdraws from, with what they already did. */
  async #assertBought(db: Db, order: WholeOrder, items: readonly LineQuantity[]): Promise<void> {
    const known = await db
      .selectFrom("withdrawal_statement_line as line")
      .innerJoin("withdrawal_statement as one", "one.id", "line.withdrawal_statement_id")
      .select(["line.order_line_id as id", "line.quantity"])
      .where("one.order_id", "=", order.id)
      .execute();
    const seen = new Set<string>();
    for (const { id, quantity } of items) {
      const line = order.lines.find((one) => one.id === id);
      if (!line || seen.has(id)) throw notFound("Unknown order item");
      seen.add(id);
      const before = known.reduce((sum, one) => sum + (one.id === id ? one.quantity : 0), 0);
      if (before + quantity > line.quantity) {
        throw notAllowed("The customer cannot withdraw from more items than they bought");
      }
    }
  }

  /** @param order The order. @param items What the customer withdraws from. @param statementId The statement. @param isShipped Whether the parcel has left. */
  async #settle(
    order: WholeOrder,
    items: readonly LineQuantity[],
    statementId: string,
    isShipped: boolean,
  ): Promise<void> {
    const { orderChanges, alerts, logger } = this.deps;
    const isWhole = order.lines.every(
      (line) => items.find(({ id }) => id === line.id)?.quantity === line.quantity,
    );
    try {
      if (isShipped) {
        await orderChanges.requestReturn(order.id, items, { statementId });
        return;
      }
      if (isWhole) {
        await orderChanges.cancel(order.id);
        return;
      }
      // A part of an order cannot be cancelled at the supplier without an operator.
    } catch (error) {
      logger.error(error, { doing: "Settling a withdrawal" });
    }
    await alerts.raise("withdrawalToSettle", { number: order.number });
  }

  /** @param token A link. @returns Its order, or null. */
  async #find(token: string): Promise<WholeOrder | null> {
    const id = this.deps.links.verify("withdrawal", token);
    return id ? this.deps.orders.read(id) : null;
  }
}

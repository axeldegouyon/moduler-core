import type {
  FulfilmentStage,
  SupplierGateway,
  SupplierOrderSnapshot,
  Tracking,
} from "@moduler/config";
import { type LinePart, partsOf } from "../catalog/index.js";
import { anyOf, type Db } from "../platform/database.js";
import { conflict, notAllowed, notFound } from "../platform/errors.js";
import { newId } from "../platform/ids.js";
import type { DateRange } from "./estimate.js";
import { OWN } from "./gateways.js";
import type { SupplierOrderRecord, SupplierRecord } from "./records.js";
import { applySnapshot, hasLeft } from "./stages.js";
import type { Suppliers } from "./suppliers.js";

/** An order that is on its way for longer than this never arrived: the server stopped meanwhile. */
const SENDING_MS = 5 * 60_000;
const MAX_ERROR = 500;

/** Who says that a stage is reached. */
export type StageSource = "callback" | "poll" | "operator" | "store";
export interface StageAuthor {
  source: StageSource;
  operatorId?: string | null;
}

/** What to ship, for an order that is being placed. */
export interface NewSupplierOrder {
  orderId: string;
  currencyCode: string;
  parts: readonly LinePart[];
  shipping: { methodId: string; cost: number; estimate: DateRange } | null;
}

/** What a change of an order brought. */
export interface StageOutcome {
  orderId: string;
  /** The stage that was just reached; null when it is the same as before. */
  stage: FulfilmentStage | null;
  /** How many times the order reached it before: an operator may move it back. */
  timesBefore: number;
  occurredAt: Date;
  hasStopped: boolean;
  source: StageSource;
}

/**
 * What the supplier does with the orders: the rows of an order at its supplier. It only writes them;
 * the orders decide what follows.
 */
export class SupplierOrders {
  /** @param deps The database and the suppliers. */
  constructor(private readonly deps: { db: Db; suppliers: Pick<Suppliers, "gateway"> }) {}

  /**
   * Write down what the supplier will have to ship, at the costs of the moment. A change of the
   * catalog or of the supplier does not touch it any more.
   *
   * @param db The transaction that places the order.
   * @param order What to ship.
   */
  async prepare(db: Db, { orderId, currencyCode, parts, shipping }: NewSupplierOrder) {
    const supplier = await this.#supplierFor(db, shipping?.methodId);
    const id = newId("suporder");
    const lines = await this.#lines(db, id, supplier, parts, currencyCode);
    const missing = missingOf(supplier, lines);
    await db
      .insertInto("supplier_order")
      .values({
        ...{ id, order_id: orderId, idempotency_key: `order:${orderId}` },
        supplier_id: supplier?.id ?? null,
        shipping_method_id: shipping?.methodId ?? null,
        handoff_status: missing ? "UNROUTED" : "PENDING",
        last_error: missing,
        shipping_cost: shipping?.cost ?? null,
        currency_code: currencyCode,
        estimated_delivery_from: shipping?.estimate.from ?? null,
        estimated_delivery_to: shipping?.estimate.to ?? null,
      })
      .execute();
    if (lines.length > 0) await db.insertInto("supplier_order_line").values(lines).execute();
  }

  /**
   * Map again the lines that had no product at the supplier.
   *
   * @param db The transaction.
   * @param order An order that waits for it.
   * @returns Whether it can be sent now.
   */
  async complete(db: Db, order: SupplierOrderRecord): Promise<boolean> {
    const supplier = order.supplier_id
      ? await this.supplierOf(order, db)
      : await this.#supplierFor(db);
    const known = await db
      .selectFrom("supplier_order_line as line")
      .innerJoin("order_line", "order_line.id", "line.order_line_id")
      .select(["order_line.id", "order_line.variant_id", "order_line.sku"])
      .select(["order_line.quantity", "order_line.components"])
      .distinctOn("order_line.id")
      .where("line.supplier_order_id", "=", order.id)
      .execute();
    const lines = await this.#lines(db, order.id, supplier, partsOf(known), order.currency_code!);
    const missing = missingOf(supplier, lines);
    if (missing) return false;
    await db.deleteFrom("supplier_order_line").where("supplier_order_id", "=", order.id).execute();
    await db.insertInto("supplier_order_line").values(lines).execute();
    await this.#write(db, order.id, {
      supplier_id: supplier!.id,
      handoff_status: "PENDING",
      last_error: null,
    });
    return true;
  }

  /** @param db The transaction. @param by The id of the order, or of its row at the supplier. @returns The row, which nobody else changes until the end. */
  async lock(
    db: Db,
    by: { orderId: string } | { id: string },
  ): Promise<SupplierOrderRecord | undefined> {
    return db
      .selectFrom("supplier_order")
      .selectAll()
      .$if("orderId" in by, (query) =>
        query.where("order_id", "=", (by as { orderId: string }).orderId),
      )
      .$if("id" in by, (query) => query.where("id", "=", (by as { id: string }).id))
      .forUpdate()
      .executeTakeFirst();
  }

  /** @param db The database. @param id An order at the supplier. @returns What it ships, by SKU. */
  async contentOf(db: Db, id: string): Promise<{ supplierSku: string; quantity: number }[]> {
    return db
      .selectFrom("supplier_order_line")
      .select("supplier_sku as supplierSku")
      .select((select) => select.cast<number>(select.fn.sum("quantity"), "integer").as("quantity"))
      .where("supplier_order_id", "=", id)
      .groupBy("supplier_sku")
      .orderBy("supplier_sku")
      .execute();
  }

  /** @param order An order. @param db The database. @returns Who ships it. */
  async supplierOf(
    { supplier_id }: Pick<SupplierOrderRecord, "supplier_id">,
    db: Db = this.deps.db,
  ): Promise<SupplierRecord> {
    const supplier = supplier_id
      ? await db.selectFrom("supplier").selectAll().where("id", "=", supplier_id).executeTakeFirst()
      : undefined;
    if (!supplier) throw notFound("The order has no supplier");
    return supplier;
  }

  /** @param order An order. @returns What talks to its supplier. */
  async gatewayOf(order: Pick<SupplierOrderRecord, "supplier_id">): Promise<SupplierGateway> {
    return this.deps.suppliers.gateway(await this.supplierOf(order));
  }

  /**
   * Take an order to send it. It cannot be cancelled nor sent twice at the same instant.
   *
   * @param db The transaction.
   * @param id The order at the supplier.
   * @returns It, or null when there is nothing to send any more.
   */
  async claim(db: Db, id: string): Promise<SupplierOrderRecord | null> {
    const order = await this.lock(db, { id });
    if (order?.handoff_status !== "PENDING" || isSending(order)) return null;
    const attempts = order.attempts + 1;
    await this.#write(db, id, { sending_since: new Date(), attempts });
    return { ...order, attempts };
  }

  /** @param db The transaction. @param id The order at the supplier. @param failure Why it was not sent. @param next When to try again; null for an operator to place it. */
  async failed(db: Db, id: string, failure: string, next: Date | null): Promise<void> {
    await this.#write(db, id, {
      handoff_status: next ? "PENDING" : "IN_MANUAL_QUEUE",
      sending_since: null,
      next_attempt_at: next,
      last_error: failure.slice(0, MAX_ERROR),
    });
  }

  /**
   * Write down that the supplier has the order.
   *
   * @param db The transaction.
   * @param order The order, locked.
   * @param ref Its number at the supplier; null when the store ships by itself.
   * @param author Who says so.
   * @returns What it brought.
   */
  async received(
    db: Db,
    order: SupplierOrderRecord,
    ref: string | null,
    author: StageAuthor,
  ): Promise<StageOutcome> {
    const { handoff_status: status } = order;
    if (status !== "PENDING" && status !== "IN_MANUAL_QUEUE" && status !== "UNROUTED") {
      throw conflict("This order was already sent or cancelled");
    }
    if (author.operatorId && isSending(order)) {
      throw conflict("The order is being sent to the supplier: try again");
    }
    await this.#write(db, order.id, {
      handoff_status: ref ? "SUBMITTED" : "BY_HAND",
      supplier_ref: ref,
      submitted_at: new Date(),
      ...{ sending_since: null, next_attempt_at: null, last_error: null },
    });
    return this.#reach(db, order, "RECEIVED", author);
  }

  /**
   * Write down what the supplier says of an order.
   *
   * @param db The transaction.
   * @param order The order, locked.
   * @param snapshot What the supplier says.
   * @param source How it was learnt.
   * @returns What it brought.
   */
  async apply(
    db: Db,
    order: SupplierOrderRecord,
    snapshot: SupplierOrderSnapshot,
    source: StageSource,
  ): Promise<StageOutcome> {
    const { reached, hasStopped } = applySnapshot(order, snapshot);
    await this.#write(db, order.id, {
      ...(snapshot.stage && { supplier_stage: snapshot.stage }),
      on_hold: snapshot.onHold,
      hold_reason: snapshot.onHold ? (snapshot.holdReason ?? null) : null,
      ...(snapshot.plannedDeliveryAt && { planned_delivery_at: snapshot.plannedDeliveryAt }),
    });
    const occurredAt = snapshot.occurredAt ?? new Date();
    await this.#addParcels(db, order.id, snapshot.trackings, occurredAt);
    const outcome = await this.#reach(db, order, reached, { source }, occurredAt, snapshot);
    return { ...outcome, hasStopped };
  }

  /**
   * Move an order to the stage that an operator chooses.
   *
   * @param db The transaction.
   * @param order The order, locked.
   * @param stage The stage.
   * @param parcel Its parcel, once it has left.
   * @param operatorId Who says so.
   * @returns What it brought.
   */
  async move(
    db: Db,
    order: SupplierOrderRecord,
    stage: Exclude<FulfilmentStage, "CANCELLED">,
    parcel: Tracking | undefined,
    operatorId: string,
  ): Promise<StageOutcome> {
    if (order.stage === "CANCELLED") throw notAllowed("The order is cancelled");
    if (isSending(order)) throw conflict("The order is being sent to the supplier: try again");
    await this.#write(db, order.id, {
      ...(!order.supplier_ref && { handoff_status: "BY_HAND", next_attempt_at: null }),
      ...{ on_hold: false, hold_reason: null },
    });
    const now = new Date();
    if (parcel) await this.#addParcels(db, order.id, [parcel], now);
    const reached = order.stage === stage ? null : stage;
    return this.#reach(db, order, reached, { source: "operator", operatorId }, now);
  }

  /**
   * Stop an order.
   *
   * @param db The transaction.
   * @param order The order, locked.
   * @param author Who stops it.
   * @returns What it brought.
   * @throws {StoreError} If its parcel has left, or if it is on its way to the supplier.
   */
  async cancel(db: Db, order: SupplierOrderRecord, author: StageAuthor): Promise<StageOutcome> {
    if (hasLeft(order.stage)) {
      throw notAllowed("A shipped order cannot be cancelled; open a return instead");
    }
    if (isSending(order)) throw conflict("The order is being sent to the supplier: try again");
    await this.#write(db, order.id, {
      handoff_status: "CANCELLED",
      next_attempt_at: null,
      ...{ on_hold: false, hold_reason: null },
    });
    return this.#reach(db, order, order.stage === "CANCELLED" ? null : "CANCELLED", author);
  }

  /** @param orderId The order. @param id One of its parcels. @param parcel What it should be. */
  async correctParcel(orderId: string, id: string, parcel: Tracking): Promise<void> {
    const { db } = this.deps;
    const { numUpdatedRows } = await db
      .updateTable("shipment")
      .set({
        ...{ carrier: parcel.carrier, tracking_number: parcel.trackingNumber },
        tracking_url: parcel.trackingUrl ?? null,
      })
      .where("id", "=", id)
      .where("supplier_order_id", "in", (select) =>
        select.selectFrom("supplier_order").select("id").where("order_id", "=", orderId),
      )
      .executeTakeFirst();
    if (numUpdatedRows === 0n) throw notFound("This parcel does not exist");
  }

  /** @param db The transaction. @param methodId The way to ship that was chosen. @returns Who offers it; without one, who ships the orders now. */
  async #supplierFor(db: Db, methodId?: string): Promise<SupplierRecord | null> {
    const query = db.selectFrom("supplier").selectAll("supplier");
    const supplier = await (
      methodId
        ? query
            .innerJoin("shipping_method", "shipping_method.supplier_id", "supplier.id")
            .where("shipping_method.id", "=", methodId)
        : query.where("supplier.is_active", "=", true).where("supplier.deleted_at", "is", null)
    ).executeTakeFirst();
    return supplier ?? null;
  }

  /** @param db The transaction. @param id The order at the supplier. @param supplier Who ships. @param parts What. @param currency The currency of the order. @returns The lines. */
  async #lines(
    db: Db,
    id: string,
    supplier: SupplierRecord | null,
    parts: readonly LinePart[],
    currency: string,
  ) {
    const products = supplier
      ? await db
          .selectFrom("supplier_product")
          .selectAll()
          .where("supplier_id", "=", supplier.id)
          .where("variant_id", "=", anyOf(parts.map(({ variant_id }) => variant_id)))
          .execute()
      : [];
    const lines = parts.map(({ order_line_id, variant_id, sku, quantity }) => {
      const product = products.find((one) => one.variant_id === variant_id);
      return {
        ...{ id: newId("line"), supplier_order_id: id, order_line_id, quantity },
        supplier_product_id: product?.id ?? null,
        supplier_sku: product?.supplier_sku ?? sku ?? variant_id,
        unit_cost: product?.unit_cost ?? 0,
        currency_code: product?.currency_code ?? currency,
      };
    });
    // Two parts of a bundle may be the same product for the supplier.
    const merged = new Map<string, (typeof lines)[number]>();
    for (const line of lines) {
      const key = `${line.order_line_id}|${line.supplier_sku}`;
      const same = merged.get(key);
      if (same) same.quantity += line.quantity;
      else merged.set(key, line);
    }
    return [...merged.values()];
  }

  /** @param db The transaction. @param id The order at the supplier. @param changes The columns that change. */
  async #write(db: Db, id: string, changes: Partial<SupplierOrderRecord>): Promise<void> {
    await db
      .updateTable("supplier_order")
      .set({ ...changes, updated_at: new Date() })
      .where("id", "=", id)
      .execute();
  }

  /** @param db The transaction. @param id The order at the supplier. @param parcels Its parcels. @param at When they left. Those that are known stay as they are. */
  async #addParcels(db: Db, id: string, parcels: readonly Tracking[], at: Date): Promise<void> {
    if (parcels.length === 0) return;
    await db
      .insertInto("shipment")
      .values(
        parcels.map(({ carrier, trackingNumber, trackingUrl }) => ({
          ...{ id: newId("ship"), supplier_order_id: id, carrier, shipped_at: at },
          tracking_number: trackingNumber,
          // The customers click on it: a supplier can only send them to a page.
          tracking_url: /^https?:\/\//i.test(trackingUrl ?? "") ? trackingUrl! : null,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(["supplier_order_id", "tracking_number"]).doNothing(),
      )
      .execute();
  }

  /** @param db The transaction. @param order The order. @param stage The stage that it reaches, if it reaches one. @param author Who says so. @param at When. @param snapshot What the supplier says. @returns What it brought. */
  async #reach(
    db: Db,
    order: SupplierOrderRecord,
    stage: FulfilmentStage | null,
    { source, operatorId = null }: StageAuthor,
    at = new Date(),
    snapshot?: SupplierOrderSnapshot,
  ): Promise<StageOutcome> {
    const outcome = {
      ...{ orderId: order.order_id, stage, occurredAt: at, source },
      ...{ timesBefore: 0, hasStopped: false },
    };
    if (!stage) return outcome;
    const before = await db
      .selectFrom("order_stage_event")
      .select("id")
      .where("supplier_order_id", "=", order.id)
      .where("stage", "=", stage)
      .execute();
    await db
      .insertInto("order_stage_event")
      .values({
        ...{ id: newId("stage"), supplier_order_id: order.id, stage, source, occurred_at: at },
        supplier_status: snapshot?.supplierStatus ?? null,
        recorded_by: operatorId,
      })
      .execute();
    await this.#write(db, order.id, { stage });
    if (stage === "DELIVERED") {
      await db
        .updateTable("shipment")
        .set({ delivered_at: at })
        .where("supplier_order_id", "=", order.id)
        .where("delivered_at", "is", null)
        .execute();
    }
    return { ...outcome, timesBefore: before.length };
  }
}

/** @param order An order. @returns Whether it is on its way to the supplier at this instant. */
function isSending({ sending_since }: SupplierOrderRecord): boolean {
  return sending_since !== null && Date.now() - sending_since.getTime() < SENDING_MS;
}

/** @param supplier Who ships. @param lines The lines. @returns What the supplier does not know, in words; null when it can ship all. */
function missingOf(
  supplier: SupplierRecord | null,
  lines: readonly { supplier_product_id: string | null; supplier_sku: string }[],
): string | null {
  if (!supplier) return "The store has no active supplier";
  if (supplier.adapter_key === OWN) return null;
  const missing = lines.filter(({ supplier_product_id }) => !supplier_product_id);
  if (missing.length === 0) return null;
  const skus = missing.map(({ supplier_sku }) => supplier_sku).join(", ");
  return `No product at the supplier for: ${skus}`.slice(0, MAX_ERROR);
}

import { type StoreConfig, SupplierError, type SupplierOrderRequest } from "@moduler/config";
import { MedusaError } from "@medusajs/framework/utils";
import type SupplyModuleService from "../../modules/supply/service";
import type { SupplierOrderRecord } from "../../modules/supply/service";
import { isAlertDue, type OperatorAlerts } from "../alerts/operator-alerts";
import { runEach } from "../../lib/run-each";
import { stageEventId } from "../events/event-ids";
import type { EventPublisher } from "../events/event-publisher";
import type { OrderLock } from "../orders/order-lock";
import { OWN } from "./gateway-registry";
import type { OwnDelivery, OwnOrderParts } from "./own-delivery";
import type { PaidOrder, PaidOrderReader } from "./paid-order";
import type { ShippingQuote, ShippingQuoteService } from "./shipping-quotes";
import type { Suppliers } from "./suppliers";

interface Dependencies {
  supply: SupplyModuleService;
  suppliers: Pick<Suppliers, "active" | "ofOrder" | "gateway">;
  quotes: Pick<ShippingQuoteService, "quote">;
  own: Pick<OwnDelivery, "partsOf">;
  orders: PaidOrderReader;
  events: Pick<EventPublisher, "publish">;
  alerts: Pick<OperatorAlerts, "raise">;
  lock: Pick<OrderLock, "run">;
  settings: StoreConfig["handoff"];
}

/**
 * Sends paid orders to the supplier, or to the operator's queue when that fails. The orders of a
 * store without an external supplier stay with it.
 */
export class OrderRouting {
  /** @param deps The services routing relies on. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Route a paid order. Calling it again for the same order changes nothing.
   *
   * @param orderId The order whose payment is captured.
   * @returns The supplier order.
   * @throws {MedusaError} If the order does not exist or cannot be mapped to the supplier.
   */
  async route(orderId: string): Promise<SupplierOrderRecord> {
    const { supply, suppliers } = this.deps;
    const order = await this.readOrder(orderId);
    // An order goes on with who has it, even when the store has changed its supplier since.
    let supplierOrder = await this.find(orderId);
    if (!supplierOrder) {
      const isOwn = (await suppliers.active()).adapter_key === OWN;
      supplierOrder = await (isOwn ? this.createOwnOrder(order) : this.createSupplierOrder(order));
    }
    if (supplierOrder.handoff_status === "PENDING" && supplierOrder.attempts === 0) {
      await this.handOff(supplierOrder, order);
    }
    return (await supply.retrieveSupplierOrder(supplierOrder.id)) as SupplierOrderRecord;
  }

  /**
   * Find the supplier order of an order. An order that has none yet, because it is not paid or
   * could not be sent, becomes one of the store itself.
   *
   * @param orderId The order.
   * @returns The supplier order.
   * @throws {MedusaError} If the order does not exist.
   */
  async ensure(orderId: string): Promise<SupplierOrderRecord> {
    return (await this.find(orderId)) ?? this.createOwnOrder(await this.readOrder(orderId));
  }

  /**
   * Try again the orders whose last attempt failed.
   *
   * @returns How many were tried.
   * @throws {AggregateError} If some could not be tried, once the others have been.
   */
  async retryPending(): Promise<number> {
    const { supply, lock } = this.deps;
    const pending = await supply.listSupplierOrders({ handoff_status: "PENDING" });
    await runEach(
      pending.map(
        ({ id, order_id }) =>
          () =>
            lock.run(order_id, async () => {
              // It may have been sent or cancelled while this run waited for the lock.
              const supplierOrder = (await supply.retrieveSupplierOrder(id)) as SupplierOrderRecord;
              if (supplierOrder.handoff_status !== "PENDING") return;
              await this.handOff(supplierOrder, await this.readOrder(order_id));
            }),
      ),
    );
    return pending.length;
  }

  /**
   * Alert on the orders still not handed off after the store's delay, then once a day while
   * they wait. What was already told is kept with the order, so a skipped run loses nothing.
   *
   * @param now The current time.
   * @throws {AggregateError} If some orders could not be read, once the others have been.
   */
  async alertStuck(now: Date = new Date()): Promise<void> {
    const { alertAfterHours } = this.deps.settings;
    const limit = now.getTime() - alertAfterHours * 3_600_000;
    const stuck = await this.deps.supply.listSupplierOrders({
      handoff_status: ["PENDING", "IN_MANUAL_QUEUE"],
      created_at: { $lt: new Date(limit) },
    } as never);
    const due = stuck.filter(({ alerted_at }) => isAlertDue(alerted_at, now));
    await runEach(
      due.map(({ id, order_id }) => async () => {
        const order = await this.deps.orders.read(order_id);
        await this.deps.alerts.raise("orderWaiting", {
          number: order?.number ?? order_id,
          hours: alertAfterHours,
        });
        await this.deps.supply.updateSupplierOrders({ id, alerted_at: now });
      }),
    );
  }

  /**
   * Record that an operator placed an order in the supplier's portal.
   *
   * @param supplierOrderId The supplier order, in the queue.
   * @param supplierRef The supplier's reference.
   * @param operatorId Who placed it.
   */
  async markPlacedByHand(
    supplierOrderId: string,
    supplierRef: string,
    operatorId: string,
  ): Promise<void> {
    const { supply, lock } = this.deps;
    const { order_id: orderId } = await supply.retrieveSupplierOrder(supplierOrderId);
    // The same lock as routing: an order is never sent while an operator places it.
    await lock.run(orderId, () =>
      supply.markSubmitted(supplierOrderId, supplierRef, { source: "operator", operatorId }),
    );
    await this.publishReceived(await this.readOrder(orderId));
  }

  /**
   * Send an order to the supplier once, and record the outcome.
   *
   * @param supplierOrder The pending supplier order.
   * @param order The paid order.
   */
  private async handOff(supplierOrder: SupplierOrderRecord, order: PaidOrder): Promise<void> {
    const { supply, suppliers, alerts, settings } = this.deps;
    const supplier = await suppliers.ofOrder(supplierOrder.id);
    if (supplier.adapter_key === OWN) {
      // Nobody else to tell: the order waits for the operators, who prepare it.
      await supply.setStage(
        { supplierOrderId: supplierOrder.id, stage: "RECEIVED", source: "store" },
        () => this.publishReceived(order),
      );
      return;
    }
    let ref: string;
    try {
      const request = await this.toRequest(supplierOrder, order);
      ({ ref } = await suppliers.gateway(supplier).placeOrder(request));
    } catch (error) {
      const known = error instanceof SupplierError;
      const status = await supply.recordHandoffFailure(
        supplierOrder.id,
        {
          // An unknown error may quote the request, which holds the customer's address.
          message: known ? error.message : `Unexpected ${(error as Error).name}`,
          retryable: known ? error.retryable : true,
        },
        settings.attempts,
      );
      if (status === "IN_MANUAL_QUEUE") {
        await alerts.raise("orderByHand", { number: order.number });
      }
      return;
    }
    await supply.markSubmitted(supplierOrder.id, ref, { source: "callback" });
    await this.publishReceived(order);
  }

  /** @param orderId An order. @returns Its supplier order, if it has one. */
  private async find(orderId: string): Promise<SupplierOrderRecord | undefined> {
    const [known] = await this.deps.supply.listSupplierOrders({ order_id: orderId });
    return known as SupplierOrderRecord | undefined;
  }

  /** @param order An order. @returns What its shipping costs today, or null. */
  private quote(order: PaidOrder): Promise<ShippingQuote | null> {
    return this.deps.quotes.quote(
      {
        countryCode: order.recipient.countryCode,
        currencyCode: order.currencyCode,
        weightG: order.weightG,
        total: order.itemsTotal,
      },
      order.shippingMethodCode,
    );
  }

  /**
   * Create the order that the store prepares and ships itself.
   *
   * @param order The order.
   * @returns The supplier order, new or existing.
   */
  private async createOwnOrder(order: PaidOrder): Promise<SupplierOrderRecord> {
    const [quote, parts] = await Promise.all([this.quote(order), this.deps.own.partsOf(order)]);
    return this.deps.supply.createPendingOrder({
      ...describe(order, parts.products),
      shippingMethodId: parts.methodId,
      shippingCost: quote?.cost ?? 0,
      estimate: quote?.estimate ?? parts.estimate,
    });
  }

  /**
   * Create the supplier order with the costs of the day.
   *
   * @param order The paid order.
   * @returns The supplier order, new or existing.
   * @throws {MedusaError} If the method or a variant is not mapped to the supplier.
   */
  private async createSupplierOrder(order: PaidOrder): Promise<SupplierOrderRecord> {
    const { supply, suppliers } = this.deps;
    const supplier = await suppliers.active();
    const products = await supply.listSupplierProducts({
      supplier_id: supplier.id,
      variant_id: order.items.map((item) => item.variantId),
    });
    const byVariant = new Map(products.map((product) => [product.variant_id, product]));
    const unmapped = order.items.filter((item) => !byVariant.has(item.variantId));
    if (unmapped.length > 0) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Variants without a supplier SKU: ${unmapped.map((item) => item.variantId).join(", ")}`,
      );
    }
    const quote = await this.quote(order);
    if (!quote) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `No supplier rate for method ${order.shippingMethodCode}`,
      );
    }
    return supply.createPendingOrder({
      ...describe(order, byVariant),
      shippingMethodId: quote.methodId,
      shippingCost: quote.cost,
      estimate: quote.estimate,
    });
  }

  /**
   * Build the supplier's request with fulfilment fields only.
   *
   * @param supplierOrder The supplier order.
   * @param order The paid order.
   * @returns The request.
   */
  private async toRequest(
    supplierOrder: SupplierOrderRecord,
    order: PaidOrder,
  ): Promise<SupplierOrderRequest> {
    const lines = await this.deps.supply.listSupplierOrderLines(
      { supplier_order_id: supplierOrder.id },
      { relations: ["supplier_product"] },
    );
    const quantities = new Map<string, number>();
    for (const { supplier_product, quantity } of lines) {
      const sku = supplier_product.supplier_sku;
      quantities.set(sku, (quantities.get(sku) ?? 0) + quantity);
    }
    return {
      idempotencyKey: supplierOrder.idempotency_key,
      reference: String(order.number),
      shippingMethodCode: order.shippingMethodCode,
      recipient: order.recipient,
      lines: [...quantities].map(([supplierSku, quantity]) => ({ supplierSku, quantity })),
    };
  }

  /**
   * Tell the sinks that the supplier has the order.
   *
   * @param order The paid order.
   */
  private async publishReceived(order: PaidOrder): Promise<void> {
    await this.deps.events.publish({
      name: "order.stage_changed",
      eventId: stageEventId(order.id, "RECEIVED"),
      subjectId: order.subjectId,
      customerId: order.customerId,
      properties: { order_id: order.id, order_number: order.number, stage: "RECEIVED" },
    });
  }

  /**
   * Read an order.
   *
   * @param orderId The order.
   * @returns The order.
   * @throws {MedusaError} If it does not exist.
   */
  private async readOrder(orderId: string): Promise<PaidOrder> {
    const order = await this.deps.orders.read(orderId);
    if (!order) throw new MedusaError(MedusaError.Types.NOT_FOUND, `Order ${orderId} not found`);
    return order;
  }
}

/**
 * Describe what a supplier order holds.
 *
 * @param order The order.
 * @param products The products of who delivers it, by variant; each item must have one.
 * @returns The part that does not depend on its shipping.
 */
function describe(order: PaidOrder, products: OwnOrderParts["products"]) {
  return {
    orderId: order.id,
    currencyCode: order.currencyCode,
    idempotencyKey: `order:${order.id}`,
    lines: order.items.map(({ lineItemId, variantId, quantity }) => {
      const product = products.get(variantId)!;
      return {
        orderLineItemId: lineItemId,
        supplierProductId: product.id,
        quantity,
        unitCost: Number(product.unit_cost),
        currencyCode: product.currency_code,
      };
    }),
  };
}

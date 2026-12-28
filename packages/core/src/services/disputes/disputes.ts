import type { MedusaContainer } from "@medusajs/framework/types";
import { Modules } from "@medusajs/framework/utils";
import type { DisputeProvider, StoreConfig } from "@moduler/config";
import { moneyText } from "../../lib/money";
import type AffiliatesModuleService from "../../modules/affiliates/service";
import type DisputesModuleService from "../../modules/disputes/service";
import { type DisputeRecord, type DisputeStatus, isClosed } from "../../modules/disputes/service";
import type EventsModuleService from "../../modules/events/service";
import type { OperatorAlerts } from "../alerts/operator-alerts";
import type { OrderChanges } from "../orders/order-changes";
import type { OrderReader } from "../store/order-reader";

interface Dependencies {
  container: MedusaContainer;
  store: DisputesModuleService;
  /** What reads the disputes of each payment module, by the name of the module. */
  providers: ReadonlyMap<string, DisputeProvider>;
  events: Pick<EventsModuleService, "processWebhookOnce">;
  orders: Pick<OrderReader, "read" | "findIdByPayment">;
  affiliates: Pick<AffiliatesModuleService, "holdCommission">;
  changes: Pick<OrderChanges, "onRefunded">;
  alerts: Pick<OperatorAlerts, "raise">;
  config: Pick<StoreConfig, "defaultLocale">;
}

/** How long before the deadline an operator is reminded, every day. */
const REMINDER_DAYS = 3;
const DAY_MS = 86_400_000;

/** Follows the payments that customers contest, and what they change for the store. */
export class Disputes {
  /** @param deps The services it relies on. */
  constructor(private readonly deps: Dependencies) {}

  /**
   * Tell whether a payment webhook is about a dispute.
   *
   * @param name The payment module that it is for.
   * @param body The webhook, not checked yet.
   * @returns False for any other webhook, which Medusa handles.
   */
  isAbout(name: string, body: unknown): boolean {
    if (typeof body !== "object" || body === null) return false;
    return this.deps.providers.get(name)?.isAbout(body as never) ?? false;
  }

  /**
   * Receive a webhook about a dispute. It is verified, then processed once.
   *
   * @param name The payment module that it is for.
   * @param rawBody The exact body received.
   * @param headers The headers received.
   * @returns False when the provider did not sign it.
   */
  async receive(
    name: string,
    rawBody: string,
    headers: Readonly<Record<string, unknown>>,
  ): Promise<boolean> {
    const provider = this.deps.providers.get(name);
    const webhook = await provider?.read(rawBody, headers);
    if (!provider || !webhook) return false;
    const { store, events } = this.deps;
    await events.processWebhookOnce(`dispute:${name}`, webhook.eventId, async () => {
      const payment = await this.findPayment(provider, webhook.paymentRef);
      const { dispute, before } = await store.report(name, webhook.report, payment);
      await this.apply(dispute, before);
    });
    return true;
  }

  /**
   * Record the result of a dispute that its provider did not report.
   *
   * @param id The dispute.
   * @param status Its result.
   * @param operatorId Who records it.
   * @throws {MedusaError} If it already has a result.
   */
  async close(id: string, status: "WON" | "LOST", operatorId: string): Promise<void> {
    const dispute = await this.deps.store.close(id, status, operatorId);
    await this.settle(dispute);
  }

  /**
   * Remind the operators of the disputes that nobody answered and whose deadline is near.
   *
   * @param now The current time.
   */
  async remind(now: Date = new Date()): Promise<void> {
    const due = await this.deps.store.listPaymentDisputes({
      status: "OPEN",
      due_by: { $gte: now, $lte: new Date(now.getTime() + REMINDER_DAYS * DAY_MS) },
    } as never);
    for (const dispute of due) await this.alert("disputeDue", dispute);
  }

  /** @param dispute A dispute. @returns Where the store answers it, if anywhere. */
  portalUrl({ provider, provider_ref }: DisputeRecord): string | null {
    return this.deps.providers.get(provider)?.portalUrl(provider_ref) ?? null;
  }

  /**
   * Do what a new status asks for. Doing it again changes nothing.
   *
   * @param dispute The dispute.
   * @param before Its status before; null for a new one.
   */
  private async apply(dispute: DisputeRecord, before: DisputeStatus | null): Promise<void> {
    await this.settle(dispute);
    if (dispute.status === before) return;
    if (dispute.status === "OPEN") await this.alert("disputeOpened", dispute);
    else if (isClosed(dispute.status)) {
      await this.alert(dispute.status === "WON" ? "disputeWon" : "disputeLost", dispute);
    } else if (before === null) await this.alert("disputeOpened", dispute);
  }

  /**
   * Hold the commission of the order while one of its disputes is open. Then release it, or take
   * the lost amount off it.
   *
   * @param dispute The dispute that changed.
   */
  private async settle({ order_id }: DisputeRecord): Promise<void> {
    if (!order_id) return;
    const { store, affiliates, changes } = this.deps;
    const all = await store.listPaymentDisputes({ order_id });
    // What is lost is taken off first, so that a commission is never released at its full amount.
    if (all.some(({ status }) => status === "LOST")) await changes.onRefunded(order_id);
    await affiliates.holdCommission(
      order_id,
      all.some(({ status }) => !isClosed(status)),
    );
  }

  /**
   * Find the payment of a dispute, and its order.
   *
   * @param provider The provider.
   * @param ref The id it gives to the payment.
   * @returns Their ids; null for a payment that is not from the store.
   */
  private async findPayment(provider: DisputeProvider, ref: string | null) {
    if (!ref) return { paymentId: null, orderId: null };
    const { container, orders } = this.deps;
    const [payment] = await container
      .resolve(Modules.PAYMENT)
      .listPayments({ data: { [provider.paymentKey]: ref } } as never, {
        select: ["id"],
        take: 1,
      });
    if (!payment) return { paymentId: null, orderId: null };
    return { paymentId: payment.id, orderId: await orders.findIdByPayment(payment.id) };
  }

  /** @param name The alert. @param dispute What it is about. */
  private async alert(
    name: "disputeOpened" | "disputeDue" | "disputeWon" | "disputeLost",
    dispute: DisputeRecord,
  ): Promise<void> {
    const { orders, alerts, config } = this.deps;
    const order = dispute.order_id ? await orders.read(dispute.order_id) : null;
    await alerts.raise(name, {
      number: order?.number ?? "–",
      reference: dispute.provider_ref,
      amount: moneyText(Number(dispute.amount), dispute.currency_code, config.defaultLocale),
      // In UTC like the dashboards of the providers, with the hour: an answer an hour late is lost.
      date: dispute.due_by
        ? `${new Date(dispute.due_by).toISOString().slice(0, 16).replace("T", " ")} UTC`
        : "–",
    });
  }
}

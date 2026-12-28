import { defineWidgetConfig } from "@medusajs/admin-sdk";
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types";
import { decimalsOf } from "@moduler/config/browser";
import { useRef } from "react";
import { api, useAction, useApi } from "../lib/ui/api";
import { type DisputeRow, DisputeTable } from "../lib/orders/disputes";
import { type InvoiceRow, InvoiceTable } from "../lib/orders/invoices";
import { useText } from "../lib/ui/text";
import { FormDrawer, Panel, Ready } from "../lib/ui/components";

/** The invoice of an order and its credit notes. */
function Invoices({ order }: { order: AdminOrder }) {
  const { t } = useText();
  const loaded = useApi<{ invoices: InvoiceRow[] }>(`invoices?order_id=${order.id}`);
  const { run } = useAction(loaded.reload);
  // The same key for every attempt of one form, so that a repeated request corrects once.
  const key = useRef(crypto.randomUUID());
  const correct = async (values: Record<string, string>) => {
    const isDone = await run(
      () =>
        api("invoices", {
          method: "POST",
          body: { ...values, order_id: order.id, key: key.current },
        }),
      t("invoices.corrected"),
    );
    if (isDone) key.current = crypto.randomUUID();
    return isDone;
  };
  const smallest = Number((10 ** -decimalsOf(order.currency_code)).toFixed(3));
  const hasInvoice = loaded.data?.invoices.some(({ type }) => type === "INVOICE");
  return (
    <Panel
      title={t("menu.invoices")}
      actions={
        hasInvoice && (
          <FormDrawer
            button={t("invoices.correct")}
            title={t("invoices.correct")}
            description={t("invoices.correctText")}
            fields={[
              {
                name: "amount",
                label: t("invoices.amount", { currency: order.currency_code.toUpperCase() }),
                type: "number",
                min: smallest,
                step: smallest,
              },
              { name: "comment", label: t("invoices.comment") },
            ]}
            submit={t("invoices.issue")}
            onSubmit={correct}
          />
        )
      }
    >
      <Ready of={loaded}>{({ invoices }) => <InvoiceTable invoices={invoices} />}</Ready>
    </Panel>
  );
}

/** The disputes of an order. Most orders have none, and show nothing. */
function Disputes({ order }: { order: AdminOrder }) {
  const { t } = useText();
  const { data, reload } = useApi<{ disputes: DisputeRow[] }>(`disputes?order_id=${order.id}`);
  if (!data?.disputes.length) return null;
  return (
    <Panel title={t("menu.disputes")}>
      <DisputeTable disputes={data.disputes} onDone={reload} />
    </Panel>
  );
}

/** What happens to the money of an order: its disputes, invoice and credit notes. */
export default function OrderPaymentWidget({ data: order }: DetailWidgetProps<AdminOrder>) {
  return (
    <>
      <Disputes order={order} />
      <Invoices order={order} />
    </>
  );
}

export const config = defineWidgetConfig({ zone: "order.details.after" });

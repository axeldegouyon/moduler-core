import { defineWidgetConfig } from "@medusajs/admin-sdk";
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types";
import { useApi } from "../lib/ui/api";
import { useText } from "../lib/ui/text";
import {
  OrderActions,
  Progress,
  StageHistory,
  type SupplierOrderRow,
} from "../lib/orders/supplier-order";
import { DataTable, Panel, Ready } from "../lib/ui/components";

interface WithdrawalRow {
  id: string;
  customer_name: string;
  confirmation_email: string;
  submitted_at: string;
  acknowledged_at: string | null;
  lines: { id: string; order_line_item_id: string; quantity: number }[];
}

/** Where the order is, what an operator can do with it, and the customer's withdrawals, on the page of an order. */
export default function OrderSupplierWidget({ data: order }: DetailWidgetProps<AdminOrder>) {
  const { t, dateTime } = useText();
  const supplierOrders = useApi<{ supplier_orders: SupplierOrderRow[] }>(
    `supplier-orders?order_id=${order.id}`,
  );
  const withdrawals = useApi<{ withdrawals: WithdrawalRow[] }>(`withdrawals?order_id=${order.id}`);
  const titleOf = (lineId: string) =>
    order.items?.find((item) => item.id === lineId)?.title ?? t("orderPage.deletedItem");
  return (
    <>
      <Ready of={supplierOrders}>
        {({ supplier_orders: rows }) => (
          <Panel
            title={t("orderPage.delivery")}
            actions={
              <OrderActions orderId={order.id} order={rows[0]} onDone={supplierOrders.reload} />
            }
          >
            <DataTable
              rows={rows}
              empty={t("orderPage.notSent")}
              columns={[
                {
                  label: t("orderPage.progress"),
                  cell: (row) => <Progress order={row} onDone={supplierOrders.reload} />,
                },
                { label: t("common.reference"), cell: (row) => row.supplier_ref ?? "–" },
                { label: t("orderPage.history"), cell: (row) => <StageHistory order={row} /> },
                {
                  label: t("orderPage.expected"),
                  cell: (row) =>
                    t("orderPage.expectedDates", {
                      from: row.estimated_delivery_from,
                      to: row.estimated_delivery_to,
                    }),
                },
              ]}
            />
          </Panel>
        )}
      </Ready>
      <Panel title={t("orderPage.withdrawals")}>
        <Ready of={withdrawals}>
          {(data) => (
            <DataTable
              rows={data.withdrawals}
              empty={t("orderPage.noWithdrawal")}
              columns={[
                { label: t("orderPage.submitted"), cell: (row) => dateTime(row.submitted_at) },
                { label: t("common.name"), cell: (row) => row.customer_name },
                { label: t("common.email"), cell: (row) => row.confirmation_email },
                {
                  label: t("orderPage.items"),
                  cell: (row) => (
                    <ul>
                      {row.lines.map((line) => (
                        <li key={line.id}>
                          {line.quantity} × {titleOf(line.order_line_item_id)}
                        </li>
                      ))}
                    </ul>
                  ),
                },
                {
                  label: t("orderPage.acknowledged"),
                  cell: (row) => dateTime(row.acknowledged_at),
                },
              ]}
            />
          )}
        </Ready>
      </Panel>
    </>
  );
}

export const config = defineWidgetConfig({ zone: "order.details.after" });

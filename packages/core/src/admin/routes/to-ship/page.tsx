import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Switch, Text } from "@medusajs/ui";
import { useId, useState } from "react";
import {
  OrderActions,
  OrderContent,
  Progress,
  type SupplierOrderRow,
} from "../../lib/orders/supplier-order";
import { useApi } from "../../lib/ui/api";
import { DataTable, Pager, Panel, Ready } from "../../lib/ui/components";
import { useText } from "../../lib/ui/text";

const LIMIT = 50;

/** The orders to place at the supplier or to ship, then all of them. */
export default function ToShipPage() {
  const { t, dateTime } = useText();
  const [isQueue, setQueue] = useState(true);
  const [offset, setOffset] = useState(0);
  const orders = useApi<{
    supplier_orders: SupplierOrderRow[];
    count: number;
    is_external: boolean;
  }>(`supplier-orders?queue=${isQueue}&limit=${LIMIT}&offset=${offset}`);
  const switchId = useId();
  return (
    <div className="flex flex-col gap-3">
      {orders.data && (
        <Text className="text-ui-fg-subtle">
          {t(orders.data.is_external ? "toShip.intro" : "toShip.introOwn")}
        </Text>
      )}
      <Panel
        title={t("menu.toShip")}
        actions={
          <>
            <label htmlFor={switchId}>{t("toShip.onlyQueue")}</label>
            <Switch
              id={switchId}
              checked={isQueue}
              onCheckedChange={(checked) => {
                setQueue(checked);
                setOffset(0);
              }}
            />
          </>
        }
      >
        <Ready of={orders}>
          {({ supplier_orders, count, is_external }) => (
            <>
              <DataTable
                rows={supplier_orders}
                empty={isQueue ? t("toShip.emptyQueue") : t("toShip.noOrders")}
                columns={[
                  {
                    label: t("common.order"),
                    cell: (row) => (
                      <a href={`/app/orders/${row.order_id}`} className="underline">
                        #{row.order_number}
                      </a>
                    ),
                  },
                  { label: t("toShip.created"), cell: (row) => dateTime(row.created_at) },
                  { label: t("toShip.content"), cell: (row) => <OrderContent order={row} /> },
                  {
                    label: t("orderPage.progress"),
                    cell: (row) => <Progress order={row} onDone={orders.reload} />,
                  },
                  ...(is_external
                    ? [
                        {
                          label: t("toShip.supplierRef"),
                          cell: (row: SupplierOrderRow) => row.supplier_ref ?? "–",
                        },
                      ]
                    : []),
                  {
                    label: t("common.actions"),
                    cell: (row) => (
                      <OrderActions orderId={row.order_id} order={row} onDone={orders.reload} />
                    ),
                  },
                ]}
              />
              <Pager offset={offset} limit={LIMIT} count={count} onChange={setOffset} />
            </>
          )}
        </Ready>
      </Panel>
    </div>
  );
}

export const config = defineRouteConfig({
  label: "menu.toShip",
  translationNs: "moduler",
  nested: "/orders",
  rank: 1,
});

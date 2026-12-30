import { Link } from "react-router";
import {
  DataTable,
  Label,
  Page,
  Pager,
  Panel,
  Ready,
  Switch,
  useApi,
  useList,
} from "@moduler/sdk/admin";
import type { ToShipList } from "./answers.ts";
import { OrderActions, OrderContent, Progress } from "./supplier-order.tsx";
import { useText } from "./text.ts";

/** The orders to place at the supplier or to ship, then all of them. */
export default function ToShipPage() {
  const { t, dateTime } = useText();
  const list = useList({ queue: "true" });
  const orders = useApi<ToShipList>(`product-physical/to-ship?${list.query}`);
  const isQueue = list.value("queue") === "true";
  return (
    <Page
      title={t("menu.toShip")}
      intro={orders.data ? t(orders.data.is_external ? "toShip.intro" : "toShip.introOwn") : ""}
      actions={
        <Label className="flex items-center gap-2">
          {t("toShip.onlyQueue")}
          <Switch
            checked={isQueue}
            onChange={(isOn) => list.search({ queue: isOn ? "true" : "false" })}
          />
        </Label>
      }
    >
      <Panel>
        <Ready of={orders}>
          {({ orders: rows, count, is_external }) => (
            <>
              <DataTable
                rows={rows}
                empty={t(isQueue ? "toShip.emptyQueue" : "toShip.noOrders")}
                columns={[
                  {
                    label: t("common.order"),
                    cell: (row) => (
                      <Link to={`/orders/${row.order_id}`} className="link">
                        #{row.order_number}
                      </Link>
                    ),
                  },
                  { label: t("common.date"), cell: (row) => dateTime(row.created_at) },
                  { label: t("toShip.content"), cell: (row) => <OrderContent order={row} /> },
                  {
                    label: t("parcels.progress"),
                    cell: (row) => <Progress order={row} onDone={orders.reload} />,
                  },
                  is_external && {
                    label: t("toShip.supplierRef"),
                    cell: (row) => row.supplier_ref ?? "–",
                  },
                  {
                    label: t("common.actions"),
                    cell: (row) => (
                      <OrderActions orderId={row.order_id} order={row} onDone={orders.reload}>
                        <OrderContent order={row} />
                      </OrderActions>
                    ),
                  },
                ]}
              />
              <Pager list={list} count={count} />
            </>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}

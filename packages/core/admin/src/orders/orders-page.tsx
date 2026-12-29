import { Link } from "react-router";
import type { OrderList } from "../server";
import {
  DataTable,
  ListSearch,
  Page,
  Pager,
  Panel,
  Ready,
  Status,
  Text,
  useApi,
  useList,
  useText,
} from "../ui";

type OrderRow = OrderList["orders"][number];

const STAGES = ["RECEIVED", "PREPARING", "SHIPPED", "DELIVERED"] as const;

/** @param order An order. @returns The code that says what happened to its money. */
export function moneyStateOf(order: Pick<OrderRow, "paid" | "refunded" | "total">): string {
  const { paid, refunded, total } = order;
  if (refunded > 0) return refunded >= paid ? "REFUNDED" : "PARTLY_REFUNDED";
  return paid >= total ? "PAID" : "NOT_PAID";
}

/** The orders in a table, on their page or on the one of a customer. */
export function OrderTable({ orders }: { orders: readonly OrderRow[] }) {
  const { t, money, dateTime } = useText();
  return (
    <DataTable
      rows={orders}
      empty={t("orders.none")}
      columns={[
        {
          label: t("common.order"),
          cell: ({ id, number }) => (
            <Link to={`/orders/${id}`} className="link">
              #{number}
            </Link>
          ),
        },
        { label: t("common.date"), cell: (row) => dateTime(row.created_at) },
        {
          label: t("orders.customer"),
          cell: ({ name, email }) => (
            <>
              <Text>{name}</Text>
              <Text isSmall={name !== null} isSubtle={name !== null}>
                {email}
              </Text>
            </>
          ),
        },
        { label: t("orders.payment"), cell: (row) => <Status code={moneyStateOf(row)} /> },
        {
          label: t("orderPage.delivery"),
          cell: ({ status, stage, handoff_status }) => (
            <Status
              code={status === "CANCELLED" ? status : (stage ?? handoff_status ?? "PENDING")}
            />
          ),
        },
        {
          label: t("orders.total"),
          isNumber: true,
          cell: ({ total, currency_code }) => money(total, currency_code),
        },
      ]}
    />
  );
}

/** Every order of the store, the last one first. */
export function OrdersPage() {
  const { t, words } = useText();
  const list = useList();
  const loaded = useApi<OrderList>(`orders?${list.query}`);
  return (
    <Page title={t("menu.orders")}>
      <Panel>
        <ListSearch
          list={list}
          label={t("orders.search")}
          choices={[
            { name: "stage", label: t("orderPage.delivery"), options: STAGES },
            {
              ...{ name: "status", label: t("common.status"), options: ["OPEN", "CANCELLED"] },
              // The same word as a dispute, that is to answer.
              optionLabel: (code) => (code === "OPEN" ? t("orders.open") : words(code)),
            },
          ]}
        />
        <Ready of={loaded}>
          {({ orders, count }) => (
            <>
              <OrderTable orders={orders} />
              <Pager list={list} count={count} />
            </>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}

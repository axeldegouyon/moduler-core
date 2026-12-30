import { Link, useParams } from "react-router";
import { useSession } from "../account/session";
import { Slot } from "../modules";
import type { Order } from "../server";
import { Address } from "./address";
import { OrderButtons } from "./order-actions";
import { DisputesPanel, InvoicesPanel, PaymentPanel } from "./order-money";
import { moneyStateOf } from "./orders-page";
import { DataTable, Facts, Page, Panel, Ready, Status, Text, useApi, useText } from "../ui";

/** What the customer bought, and what it adds up to. */
function Lines({ order }: { order: Order }) {
  const { t, money } = useText();
  const { currency_code: currency } = order;
  const totals = [
    [t("orderPage.itemTotal"), order.item_total],
    ...order.discounts.map(({ name, code, amount }) => [code ?? name, -amount] as const),
    [t("orderPage.shippingTotal"), order.shipping_total],
    [t("orderPage.taxTotal"), order.tax_total],
  ] as const;
  return (
    <Panel title={t("orderPage.items")}>
      <DataTable
        rows={order.lines}
        empty=""
        columns={[
          {
            label: t("common.product"),
            cell: (line) => (
              <div className="flex items-start gap-3">
                {line.image_url && (
                  <img src={line.image_url} alt="" className="size-10 rounded-md object-cover" />
                )}
                <div>
                  {line.product_id ? (
                    <Link to={`/products/${line.product_id}`} className="link">
                      {line.title}
                    </Link>
                  ) : (
                    line.title
                  )}
                  <Text isSmall isSubtle>
                    {[line.variant_title, line.sku].filter(Boolean).join(" · ")}
                  </Text>
                </div>
              </div>
            ),
          },
          {
            label: t("orderPage.quantity"),
            isNumber: true,
            cell: ({ quantity, current_quantity }) =>
              current_quantity === quantity
                ? quantity
                : t("orderPage.left", { quantity, left: current_quantity }),
          },
          {
            label: t("orderPage.unitPrice"),
            isNumber: true,
            cell: (line) => money(line.unit_price, currency),
          },
          { label: t("invoices.rate"), isNumber: true, cell: (line) => `${line.vat_rate} %` },
          {
            label: t("orders.total"),
            isNumber: true,
            cell: (line) => money(line.total, currency),
          },
        ]}
      />
      <dl className="ml-auto flex w-full max-w-xs flex-col gap-1 px-6 py-4 tabular-nums">
        {totals.map(([name, amount], index) => (
          <div key={index} className="text-subtle flex justify-between gap-4">
            <dt>{name}</dt>
            <dd>{money(amount, currency)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 text-base font-semibold">
          <dt>{t("orders.total")}</dt>
          <dd>{money(order.total, currency)}</dd>
        </div>
      </dl>
    </Panel>
  );
}

/** The customer's statements that they withdraw from the purchase. */
function WithdrawalsPanel({ order }: { order: Order }) {
  const { t, dateTime } = useText();
  const titleOf = (id: string) => order.lines.find((line) => line.id === id)?.title ?? "–";
  if (order.withdrawals.length === 0) return null;
  return (
    <Panel title={t("orderPage.withdrawals")}>
      <DataTable
        rows={order.withdrawals}
        empty=""
        columns={[
          { label: t("orderPage.submitted"), cell: (row) => dateTime(row.submitted_at) },
          { label: t("common.name"), cell: (row) => row.customer_name },
          { label: t("common.email"), cell: (row) => row.confirmation_email },
          {
            label: t("orderPage.items"),
            cell: ({ lines }) => (
              <ul>
                {lines.map(({ order_line_id: id, quantity }) => (
                  <li key={id}>
                    {quantity} × {titleOf(id)}
                  </li>
                ))}
              </ul>
            ),
          },
          { label: t("orderPage.acknowledged"), cell: (row) => dateTime(row.acknowledged_at) },
        ]}
      />
    </Panel>
  );
}

/** Who bought, and where the order goes. */
function CustomerPanel({ order }: { order: Order }) {
  const { t, words, nameOf } = useText();
  const { shipping_address: shipping, billing_address: billing } = order;
  return (
    <Panel title={t("orders.customer")}>
      <Facts
        facts={[
          [
            t("common.email"),
            order.customer_id ? (
              <Link key="email" to={`/customers/${order.customer_id}`} className="link">
                {order.email}
              </Link>
            ) : (
              order.email
            ),
          ],
          [t("orderPage.shipTo"), shipping ? <Address key="to" address={shipping} /> : "–"],
          ...(billing
            ? [[t("orderPage.billTo"), <Address key="bill" address={billing} />] as const]
            : []),
          [t("common.language"), nameOf("language", order.locale)],
          [t("orderPage.source"), words(order.source)],
        ]}
      />
    </Panel>
  );
}

/** Everything about an order. */
export function OrderPage() {
  const { t, dateTime } = useText();
  const { mayWrite } = useSession();
  const { id } = useParams();
  const loaded = useApi<{ order: Order }>(`orders/${id}`);
  const { reload } = loaded;
  return (
    <Ready of={loaded}>
      {({ order }) => {
        const paid = order.payments
          .filter(({ paid_at }) => paid_at)
          .reduce((sum, { amount }) => sum + amount, 0);
        const refunded = order.payments.reduce((sum, one) => sum + one.refunded, 0);
        const shared = { order, onDone: reload };
        return (
          <Page
            title={t("orderPage.title", { number: order.number })}
            intro={dateTime(order.created_at)}
            back={{ to: "/orders", label: t("menu.orders") }}
            mark={
              <>
                {order.status === "CANCELLED" && <Status code="CANCELLED" />}
                <Status code={moneyStateOf({ paid, refunded, total: order.total })} />
              </>
            }
            actions={<OrderButtons {...shared} />}
          >
            <DisputesPanel {...shared} />
            <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
              <div className="flex min-w-0 flex-col gap-4">
                <Lines order={order} />
                <Slot name="order" {...shared} />
                <WithdrawalsPanel order={order} />
                <PaymentPanel order={order} />
                <InvoicesPanel {...shared} mayCorrect={mayWrite("invoices")} />
              </div>
              <CustomerPanel order={order} />
            </div>
          </Page>
        );
      }}
    </Ready>
  );
}

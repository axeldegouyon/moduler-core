import { decimalsOf } from "@moduler/contracts/browser";
import { useRef } from "react";
import type { DisputeList, InvoiceRow, Order } from "../server";
import { DisputeTable } from "./dispute-table";
import { InvoiceTable } from "./invoice-table";
import {
  DataTable,
  FormDrawer,
  Panel,
  post,
  Ready,
  Status,
  useAction,
  useApi,
  useText,
} from "../ui";

/** The payments of an order, and what went back. */
export function PaymentPanel({ order }: { order: Order }) {
  const { t, words, money, dateTime } = useText();
  const { payments, refunds } = order;
  return (
    <Panel title={t("orders.payment")}>
      <DataTable
        rows={payments}
        empty={t("orderPage.noPayment")}
        columns={[
          { label: t("common.date"), cell: (row) => dateTime(row.paid_at ?? row.created_at) },
          { label: t("orders.provider"), cell: ({ provider }) => words(provider) },
          { label: t("common.status"), cell: ({ status }) => <Status code={status} /> },
          {
            label: t("common.reference"),
            cell: ({ provider_ref }) => <span className="break-all">{provider_ref ?? "–"}</span>,
          },
          {
            label: t("common.amount"),
            isNumber: true,
            cell: (row) => money(row.amount, row.currency_code),
          },
        ]}
      />
      {refunds.length > 0 && (
        <DataTable
          rows={refunds}
          empty=""
          columns={[
            { label: t("code.REFUND"), cell: (row) => dateTime(row.done_at ?? row.created_at) },
            { label: t("common.status"), cell: ({ status }) => <Status code={status} /> },
            { label: t("common.reason"), cell: ({ note }) => note ?? "–" },
            {
              label: t("common.amount"),
              isNumber: true,
              cell: (row) => money(-row.amount, row.currency_code),
            },
          ]}
        />
      )}
    </Panel>
  );
}

/** The invoice of an order and its credit notes. */
export function InvoicesPanel(props: { order: Order; mayCorrect: boolean; onDone: () => void }) {
  const { order, mayCorrect, onDone } = props;
  const { t } = useText();
  const loaded = useApi<{ invoices: InvoiceRow[] }>(`invoices?order_id=${order.id}`);
  const { run } = useAction(() => {
    loaded.reload();
    onDone();
  });
  // The same key for every attempt of one form, so that a repeated request corrects once.
  const key = useRef(crypto.randomUUID());
  const correct = async ({ amount, comment }: Record<string, string>) => {
    const body = { order_id: order.id, amount: Number(amount), comment, key: key.current };
    const isDone = await run(() => post("invoices", body), t("invoices.corrected"));
    if (isDone) key.current = crypto.randomUUID();
    return isDone;
  };
  const smallest = Number((10 ** -decimalsOf(order.currency_code)).toFixed(3));
  const hasInvoice = order.invoices.some(({ type }) => type === "INVOICE");
  return (
    <Panel
      title={t("invoices.title")}
      actions={
        hasInvoice &&
        mayCorrect && (
          <FormDrawer
            button={t("invoices.correct")}
            title={t("invoices.correct")}
            description={t("invoices.correctText")}
            fields={[
              {
                ...{ name: "amount", type: "number", min: smallest, step: smallest },
                label: t("invoices.amount", { currency: order.currency_code.toUpperCase() }),
              },
              { name: "comment", label: t("invoices.comment"), maxLength: 200 },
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
export function DisputesPanel({ order, onDone }: { order: Order; onDone: () => void }) {
  const { t } = useText();
  const { data, reload } = useApi<DisputeList>(
    order.disputes.length > 0 ? `disputes?order_id=${order.id}` : null,
  );
  if (!data) return null;
  return (
    <Panel title={t("menu.disputes")}>
      <DisputeTable
        disputes={data.disputes}
        onDone={() => {
          reload();
          onDone();
        }}
      />
    </Panel>
  );
}

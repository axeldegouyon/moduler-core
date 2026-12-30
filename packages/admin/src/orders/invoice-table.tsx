import { Link } from "react-router";
import type { InvoiceRow } from "../server";
import { Button, DataTable, Status, useText } from "../ui";

/** Invoices and credit notes, with a link to each PDF. */
export function InvoiceTable(props: { invoices: readonly InvoiceRow[]; withOrder?: boolean }) {
  const { t, words, money, day } = useText();
  return (
    <DataTable
      rows={props.invoices}
      empty={t("invoices.none")}
      columns={[
        { label: t("common.date"), cell: (row) => day(row.issued_on) },
        { label: t("invoices.number"), cell: (row) => row.number },
        { label: t("invoices.type"), cell: (row) => <Status code={row.type} /> },
        ...(props.withOrder
          ? [
              {
                label: t("common.order"),
                cell: (row: InvoiceRow) => (
                  <Link to={`/orders/${row.order_id}`} className="link">
                    #{row.order_number}
                  </Link>
                ),
              },
              { label: t("invoices.buyer"), cell: (row: InvoiceRow) => row.buyer },
              {
                label: t("invoices.country"),
                cell: (row: InvoiceRow) => row.country_code.toUpperCase(),
              },
            ]
          : [{ label: t("invoices.reason"), cell: (row: InvoiceRow) => words(row.reason) }]),
        {
          label: t("invoices.total"),
          isNumber: true,
          cell: (row) => money(row.type === "INVOICE" ? row.total : -row.total, row.currency_code),
        },
        {
          label: t("common.actions"),
          cell: (row) => (
            <Button asChild>
              <a
                href={`/admin/invoices/${row.id}`}
                download
                aria-label={t("invoices.downloadOne", { number: row.number })}
              >
                {t("invoices.download")}
              </a>
            </Button>
          ),
        },
      ]}
    />
  );
}

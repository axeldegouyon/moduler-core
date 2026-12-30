import { Link } from "react-router";
import type { DisputeList } from "../server";
import { Button, ConfirmButton, DataTable, post, Status, useAction, useText } from "../ui";

type DisputeRow = DisputeList["disputes"][number];

/** Disputes, with a link to where each one is answered. */
export function DisputeTable(props: { disputes: readonly DisputeRow[]; onDone: () => void }) {
  const { t, words, money, dateTime } = useText();
  const { isRunning, run } = useAction(props.onDone);
  const close = (row: DisputeRow, status: "WON" | "LOST") =>
    run(() => post(`disputes/${row.id}`, { status }), t("disputes.recorded"));
  return (
    <DataTable
      rows={props.disputes}
      empty={t("disputes.none")}
      columns={[
        { label: t("disputes.openedAt"), cell: (row) => dateTime(row.opened_at) },
        {
          label: t("common.order"),
          cell: (row) =>
            row.order_id ? (
              <Link to={`/orders/${row.order_id}`} className="link">
                #{row.order_number}
              </Link>
            ) : (
              "–"
            ),
        },
        {
          label: t("common.amount"),
          isNumber: true,
          cell: (row) => money(row.amount, row.currency_code),
        },
        { label: t("common.reason"), cell: (row) => words(row.reason) },
        { label: t("common.status"), cell: (row) => <Status code={row.status} /> },
        {
          label: t("disputes.dueBy"),
          cell: (row) => (row.status === "OPEN" ? dateTime(row.due_by) : "–"),
        },
        {
          label: t("common.actions"),
          cell: (row) => (
            <div className="flex flex-wrap gap-2">
              {row.url && (
                <Button asChild>
                  <a href={row.url} target="_blank" rel="noreferrer">
                    {t("disputes.answer", { provider: row.provider })}
                  </a>
                </Button>
              )}
              {(row.status === "OPEN" || row.status === "UNDER_REVIEW") &&
                (["WON", "LOST"] as const).map((status) => (
                  <ConfirmButton
                    key={status}
                    button={t(`disputes.${status}`)}
                    title={t(`disputes.${status}Title`)}
                    description={t(`disputes.${status}Text`)}
                    disabled={isRunning}
                    onConfirm={() => close(row, status)}
                  />
                ))}
            </div>
          ),
        },
      ]}
    />
  );
}

import { Link } from "react-router";
import {
  ConfirmButton,
  DataTable,
  post,
  Status,
  Text,
  useAction,
  useSession,
} from "@moduler/sdk/admin";
import type { Subscription } from "./answers.ts";
import { useText } from "./text.ts";

/** Subscriptions, with what happened at each renewal. */
export function SubscriptionTable(props: {
  subscriptions: readonly Subscription[];
  /** Whether to name the customer of each one. */
  withCustomer?: boolean;
  onDone: () => void;
}) {
  const { subscriptions, withCustomer, onDone } = props;
  const { t, money, day } = useText();
  const { mayWrite } = useSession();
  const { isRunning, run } = useAction(onDone);
  return (
    <DataTable
      rows={subscriptions}
      empty={t("subscriptions.none")}
      columns={[
        { label: t("common.product"), cell: (row) => `${row.quantity} × ${row.title}` },
        withCustomer === true && {
          label: t("subscriptions.customer"),
          cell: (row) => (
            <Link to={`/customers/${row.customer_id}`} className="link">
              {row.email}
            </Link>
          ),
        },
        { label: t("common.status"), cell: ({ status }) => <Status code={status} /> },
        {
          label: t("subscriptions.every"),
          cell: (row) => t("subscriptions.days", { days: row.interval_days }),
        },
        {
          label: t("common.amount"),
          isNumber: true,
          cell: (row) => money(row.amount, row.currency_code),
        },
        {
          label: t("subscriptions.next"),
          cell: (row) => (
            <>
              {day(row.next_renewal_on)}
              {row.is_last_delivery && (
                <Text isSmall isSubtle>
                  {t("subscriptions.last")}
                </Text>
              )}
            </>
          ),
        },
        {
          label: t("subscriptions.renewals"),
          cell: (row) => (
            <ul>
              {row.renewals.map((renewal) => (
                <li key={renewal.id}>
                  {day(renewal.renewal_on)} <Status code={renewal.status} />{" "}
                  {renewal.order_id ? (
                    <Link to={`/orders/${renewal.order_id}`} className="link">
                      {t("common.order")}
                    </Link>
                  ) : (
                    renewal.last_error
                  )}
                </li>
              ))}
            </ul>
          ),
        },
        {
          label: t("common.actions"),
          cell: (row) =>
            row.status !== "CANCELLED" &&
            mayWrite("subscriptions") && (
              <ConfirmButton
                button={t("subscriptions.cancel")}
                title={t("subscriptions.cancelTitle")}
                description={t("subscriptions.cancelText")}
                disabled={isRunning}
                onConfirm={() =>
                  run(() => post(`subscriptions/${row.id}/cancel`), t("subscriptions.cancelled"))
                }
              />
            ),
        },
      ]}
    />
  );
}

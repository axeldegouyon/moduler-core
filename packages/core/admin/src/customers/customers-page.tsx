import { Link } from "react-router";
import type { CustomerList } from "../server";
import {
  DataTable,
  ListSearch,
  Page,
  Pager,
  Panel,
  Ready,
  Text,
  useApi,
  useList,
  useText,
} from "../ui";

/** @param customer A customer. @returns Their name, or their email when it is not known. */
export const nameOfCustomer = (customer: {
  first_name: string | null;
  last_name: string | null;
  email: string;
}): string => [customer.first_name, customer.last_name].filter(Boolean).join(" ") || customer.email;

/** Every customer, the last one first. */
export function CustomersPage() {
  const { t, dateTime, money } = useText();
  const list = useList();
  const loaded = useApi<CustomerList>(`customers?${list.query}`);
  return (
    <Page title={t("menu.customers")}>
      <Panel>
        <ListSearch list={list} label={t("customers.search")} />
        <Ready of={loaded}>
          {({ customers, count }) => (
            <>
              <DataTable
                rows={customers}
                empty={t("customers.none")}
                columns={[
                  {
                    label: t("common.name"),
                    cell: (customer) => (
                      <>
                        <Link to={`/customers/${customer.id}`} className="link">
                          {nameOfCustomer(customer)}
                        </Link>
                        <Text isSmall isSubtle>
                          {customer.email}
                        </Text>
                      </>
                    ),
                  },
                  {
                    label: t("customers.account"),
                    cell: ({ has_account }) => t(has_account ? "common.yes" : "common.no"),
                  },
                  {
                    label: t("menu.orders"),
                    isNumber: true,
                    cell: ({ bought }) => bought.reduce((sum, { orders }) => sum + orders, 0),
                  },
                  {
                    label: t("customers.spent"),
                    isNumber: true,
                    cell: ({ bought }) =>
                      bought.map((one) => money(one.total, one.currency_code)).join(" · ") || "–",
                  },
                  { label: t("customers.since"), cell: (row) => dateTime(row.created_at) },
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

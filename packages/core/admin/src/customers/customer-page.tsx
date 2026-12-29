import { useNavigate, useParams } from "react-router";
import { useSession } from "../account/session";
import { Address } from "../orders/address";
import { OrderTable } from "../orders/orders-page";
import type { CustomerPage as Answer, OrderList } from "../server";
import { nameOfCustomer } from "./customers-page";
import { SubscriptionTable } from "./subscription-table";
import {
  ConfirmButton,
  Facts,
  FormDrawer,
  Page,
  Pager,
  Panel,
  post,
  Ready,
  remove,
  Text,
  useAction,
  useApi,
  useList,
  useText,
} from "../ui";

/** The orders of a customer. */
function Orders({ id }: { id: string }) {
  const { t } = useText();
  const list = useList();
  const loaded = useApi<OrderList>(`orders?${list.query}&customer_id=${id}`);
  return (
    <Panel title={t("menu.orders")}>
      <Ready of={loaded}>
        {({ orders, count }) => (
          <>
            <OrderTable orders={orders} />
            <Pager list={list} count={count} />
          </>
        )}
      </Ready>
    </Panel>
  );
}

/** Everything about a customer. */
export function CustomerPage() {
  const { t, dateTime } = useText();
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { mayWrite } = useSession();
  const loaded = useApi<Answer>(`customers/${id}`);
  const { run } = useAction(loaded.reload);
  const removal = useAction(() => navigate("/customers"));
  return (
    <Ready of={loaded}>
      {({ customer, addresses, cards, subscriptions }) => {
        const name = nameOfCustomer(customer);
        return (
          <Page
            title={name}
            intro={name === customer.email ? undefined : customer.email}
            back={{ to: "/customers", label: t("menu.customers") }}
            actions={
              mayWrite("customers") && (
                <>
                  <FormDrawer
                    button={t("common.edit")}
                    title={name}
                    description={t("customers.editText")}
                    fields={[
                      {
                        ...{ name: "email", label: t("common.email"), type: "email" },
                        value: customer.email,
                      },
                      {
                        ...{ name: "first_name", label: t("customers.firstName") },
                        ...{ value: customer.first_name, required: false, maxLength: 200 },
                      },
                      {
                        ...{ name: "last_name", label: t("customers.lastName") },
                        ...{ value: customer.last_name, required: false, maxLength: 200 },
                      },
                      {
                        ...{ name: "phone", label: t("common.phone"), value: customer.phone },
                        ...{ required: false, maxLength: 50 },
                      },
                    ]}
                    onSubmit={({ email, first_name = null, last_name = null, phone = null }) =>
                      run(
                        () => post(`customers/${id}`, { email, first_name, last_name, phone }),
                        t("customers.saved"),
                      )
                    }
                  />
                  <ConfirmButton
                    button={t("common.delete")}
                    title={t("customers.delete")}
                    description={t("customers.deleteText")}
                    disabled={removal.isRunning}
                    onConfirm={() =>
                      removal.run(() => remove(`customers/${id}`), t("customers.deleted"))
                    }
                  />
                  <ConfirmButton
                    button={t("customers.erase")}
                    title={t("customers.eraseTitle")}
                    description={t("customers.eraseText")}
                    disabled={removal.isRunning}
                    onConfirm={() =>
                      removal.run(() => post(`customers/${id}/erase`), t("customers.erased"))
                    }
                  />
                </>
              )
            }
          >
            <div className="grid items-start gap-4 xl:grid-cols-[1fr_22rem]">
              <div className="flex min-w-0 flex-col gap-4">
                <Orders id={id} />
                {subscriptions.length > 0 && (
                  <Panel title={t("menu.subscriptions")}>
                    <SubscriptionTable subscriptions={subscriptions} onDone={loaded.reload} />
                  </Panel>
                )}
              </div>
              <Panel title={t("customers.about")}>
                <Facts
                  facts={[
                    [t("customers.account"), t(customer.has_account ? "common.yes" : "common.no")],
                    [t("customers.since"), dateTime(customer.created_at)],
                    [t("common.phone"), customer.phone ?? "–"],
                    [
                      t("customers.cards"),
                      cards === null
                        ? t("customers.cardsAway")
                        : cards.map(({ id: card, brand, last4 }) => (
                            <Text key={card}>
                              {brand} •••• {last4}
                            </Text>
                          )),
                    ],
                    [
                      t("customers.addresses"),
                      addresses.length === 0 ? (
                        "–"
                      ) : (
                        <div key="addresses" className="flex flex-col gap-3">
                          {addresses.map((address) => (
                            <Address key={address.id} address={address} />
                          ))}
                        </div>
                      ),
                    ],
                  ]}
                />
              </Panel>
            </div>
          </Page>
        );
      }}
    </Ready>
  );
}

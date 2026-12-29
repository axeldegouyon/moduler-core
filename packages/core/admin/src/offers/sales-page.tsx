import { Link, useNavigate } from "react-router";
import { useSession, useStore } from "../account/session";
import type { SaleList } from "../server";
import { periodFields, readPeriod } from "./period-fields";
import { stateOf } from "./periods";
import {
  DataTable,
  FormDrawer,
  ListSearch,
  Page,
  Pager,
  Panel,
  post,
  Ready,
  Status,
  useAction,
  useApi,
  useList,
  useText,
} from "../ui";

/** The sales: lower prices for some products, for a time. */
export function SalesPage() {
  const { t, dateTime } = useText();
  const { mayWrite } = useSession();
  const { time_zone } = useStore();
  const navigate = useNavigate();
  const list = useList();
  const loaded = useApi<SaleList>(`sales?${list.query}`);
  const { run } = useAction();
  const create = async ({ name, ...values }: Record<string, string>) => {
    let id = "";
    const isDone = await run(async () => {
      const sale = { name, is_active: false, prices: [], ...readPeriod(values, time_zone) };
      ({ id } = await post<{ id: string }>("sales", sale));
    }, t("sales.created"));
    if (isDone) navigate(`/sales/${id}`);
    return isDone;
  };
  return (
    <Page
      title={t("menu.sales")}
      intro={t("sales.intro")}
      actions={
        mayWrite("sales") && (
          <FormDrawer
            isPrimary
            button={t("sales.create")}
            title={t("sales.create")}
            description={t("sales.createText")}
            fields={[
              { name: "name", label: t("common.name"), maxLength: 200 },
              ...periodFields(t, time_zone),
            ]}
            submit={t("common.continue")}
            onSubmit={create}
          />
        )
      }
    >
      <Panel>
        <ListSearch list={list} label={t("common.search")} />
        <Ready of={loaded}>
          {({ sales, count }) => (
            <>
              <DataTable
                rows={sales}
                empty={t("sales.none")}
                columns={[
                  {
                    label: t("common.name"),
                    cell: ({ id, name }) => (
                      <Link to={`/sales/${id}`} className="link">
                        {name}
                      </Link>
                    ),
                  },
                  {
                    label: t("common.status"),
                    cell: (sale) => <Status code={stateOf(sale.is_active, sale)} />,
                  },
                  { label: t("offers.startsAt"), cell: ({ starts_at }) => dateTime(starts_at) },
                  { label: t("offers.endsAt"), cell: ({ ends_at }) => dateTime(ends_at) },
                  {
                    label: t("sales.variants"),
                    isNumber: true,
                    cell: ({ variants }) => variants,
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

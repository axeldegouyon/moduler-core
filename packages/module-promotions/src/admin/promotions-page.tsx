import { Link, useNavigate } from "react-router";
import {
  DataTable,
  FormDrawer,
  ListSearch,
  Page,
  Pager,
  Panel,
  post,
  Ready,
  stateOf,
  Status,
  useAction,
  useApi,
  useList,
  useSession,
  useStore,
} from "@moduler/sdk/admin";
import type { PromotionList } from "./answers.ts";
import { useText } from "./text.ts";
import { PromotionFields, readPromotion } from "./promotion-fields.tsx";

/** @param t What writes texts. @param promotion A promotion. @returns What it takes off, such as `10 %`. */
export function discountOf(
  { t, money }: Pick<ReturnType<typeof useText>, "t" | "money">,
  promotion: Pick<
    PromotionList["promotions"][number],
    "kind" | "value" | "currency_code" | "applies_to"
  >,
): string {
  const { kind, value, currency_code, applies_to } = promotion;
  const amount = kind === "PERCENT" ? `${value} %` : money(value, currency_code!);
  return applies_to === "SHIPPING" ? t("promotions.onShipping", { amount }) : amount;
}

/** The promotions, with their codes. */
export default function PromotionsPage() {
  const texts = useText();
  const { t, dateTime } = texts;
  const { mayWrite } = useSession();
  const { time_zone } = useStore();
  const navigate = useNavigate();
  const list = useList();
  const loaded = useApi<PromotionList>(`promotions?${list.query}`);
  const { run } = useAction();
  const create = async (values: Record<string, string>) => {
    let id = "";
    const isDone = await run(async () => {
      const promotion = { ...readPromotion(values, time_zone), status: "DRAFT" };
      ({ id } = await post<{ id: string }>("promotions", promotion));
      if (values.code) await post(`promotions/${id}/codes`, { code: values.code });
    }, t("promotions.created"));
    if (id) navigate(`/promotions/${id}`);
    return isDone;
  };
  return (
    <Page
      title={t("menu.promotions")}
      intro={t("promotions.intro")}
      actions={
        mayWrite("promotions") && (
          <FormDrawer
            isPrimary
            button={t("promotions.create")}
            title={t("promotions.create")}
            fields={[
              {
                ...{ name: "code", label: t("promotions.code"), maxLength: 63, required: false },
                hint: t("promotions.codeHint"),
              },
            ]}
            submit={t("common.continue")}
            onSubmit={create}
          >
            <PromotionFields />
          </FormDrawer>
        )
      }
    >
      <Panel>
        <ListSearch list={list} label={t("promotions.search")} />
        <Ready of={loaded}>
          {({ promotions, count }) => (
            <>
              <DataTable
                rows={promotions}
                empty={t("promotions.none")}
                columns={[
                  {
                    label: t("common.name"),
                    cell: ({ id, name }) => (
                      <Link to={`/promotions/${id}`} className="link">
                        {name}
                      </Link>
                    ),
                  },
                  {
                    label: t("common.status"),
                    cell: (row) => <Status code={stateOf(row.status === "ACTIVE", row)} />,
                  },
                  {
                    label: t("promotions.code"),
                    cell: ({ is_automatic, code, codes }) =>
                      is_automatic
                        ? t("promotions.automatic")
                        : (codes ?? 0) > 1
                          ? t("promotions.codeCount", { count: codes ?? 0 })
                          : (code ?? "–"),
                  },
                  { label: t("promotions.discount"), cell: (row) => discountOf(texts, row) },
                  {
                    label: t("promotions.used"),
                    isNumber: true,
                    cell: ({ used, usage_limit }) =>
                      usage_limit ? `${used} / ${usage_limit}` : used,
                  },
                  { label: t("offers.endsAt"), cell: ({ ends_at }) => dateTime(ends_at) },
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

import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useSession, useStore } from "../account/session";
import type { CodeList, Promotion } from "../server";
import { stateOf } from "./periods";
import { promotionInput, PromotionFields, readPromotion } from "./promotion-fields";
import { discountOf } from "./promotions-page";
import {
  Button,
  ConfirmButton,
  DataTable,
  Facts,
  FormDrawer,
  ListSearch,
  momentOf,
  Page,
  Pager,
  Panel,
  post,
  Ready,
  remove,
  Status,
  Text,
  useAction,
  useApi,
  useList,
  useText,
} from "../ui";

/** The codes of a promotion: those that anyone types in, and the coupons of one person. */
function Codes(props: { id: string; isEditor: boolean; onDone: () => void }) {
  const { id, isEditor, onDone } = props;
  const { t, dateTime } = useText();
  const { time_zone } = useStore();
  const { mayRead } = useSession();
  const list = useList();
  const loaded = useApi<CodeList>(`promotions/${id}/codes?${list.query}`);
  const { data } = useApi<{ affiliates: { id: string; name: string }[] }>(
    mayRead("affiliates") ? "affiliates" : null,
  );
  const { isRunning, run } = useAction(() => {
    loaded.reload();
    onDone();
  });
  const [coupon, setCoupon] = useState<string | null>(null);
  const affiliates = data?.affiliates ?? [];
  const nameOf = (affiliate: string) =>
    affiliates.find((one) => one.id === affiliate)?.name ?? affiliate;
  const addCode = ({ expires_at, usage_limit, affiliate_id, code }: Record<string, string>) => {
    const body = {
      ...{ code, usage_limit: Number(usage_limit) || null },
      expires_at: momentOf(expires_at, time_zone),
      ...(affiliate_id && affiliate_id !== "NONE" && { affiliate_id }),
    };
    return run(() => post(`promotions/${id}/codes`, body), t("promotions.codeAdded"));
  };
  return (
    <Panel
      title={t("promotions.codes")}
      actions={
        isEditor && (
          <>
            <FormDrawer
              button={t("promotions.addCoupon")}
              title={t("promotions.addCoupon")}
              description={t("promotions.couponText")}
              fields={[
                { name: "email", label: t("common.email"), type: "email" },
                { name: "reason", label: t("common.reason"), maxLength: 200 },
                {
                  ...{ name: "days", label: t("promotions.days"), type: "number" },
                  ...{ min: 1, max: 365, step: 1, value: 90 },
                },
              ]}
              onSubmit={({ days, ...recipient }) =>
                run(async () => {
                  const { code } = await post<{ code: string }>(`promotions/${id}/coupons`, {
                    ...recipient,
                    days: Number(days),
                  });
                  setCoupon(code);
                }, t("promotions.codeAdded"))
              }
            />
            <FormDrawer
              button={t("promotions.addCode")}
              title={t("promotions.addCode")}
              fields={[
                { name: "code", label: t("promotions.code"), maxLength: 63 },
                {
                  ...{ name: "usage_limit", label: t("promotions.limit"), type: "number" },
                  ...{ min: 1, step: 1, required: false, hint: t("promotions.limitHint") },
                },
                {
                  ...{ name: "expires_at", label: t("offers.endsAt"), type: "datetime-local" },
                  ...{ required: false, hint: t("offers.timeZone", { zone: time_zone }) },
                },
                ...(affiliates.length > 0
                  ? [
                      {
                        ...{ name: "affiliate_id", label: t("promotions.affiliate") },
                        ...{ type: "select" as const, hint: t("promotions.affiliateHint") },
                        options: ["NONE", ...affiliates.map((one) => one.id)],
                        optionLabel: (one: string) => (one === "NONE" ? "–" : nameOf(one)),
                      },
                    ]
                  : []),
              ]}
              onSubmit={addCode}
            />
          </>
        )
      }
    >
      {coupon && (
        <Text role="status" className="px-6 py-4">
          {t("promotions.newCoupon")} <strong className="select-all">{coupon}</strong>
        </Text>
      )}
      <ListSearch list={list} label={t("promotions.searchCode")} />
      <Ready of={loaded}>
        {({ codes, count }) => (
          <>
            <DataTable
              rows={codes}
              empty={t("promotions.noCode")}
              columns={[
                { label: t("promotions.code"), cell: ({ code }) => code },
                {
                  label: t("promotions.for"),
                  cell: ({ recipient_email, reason, affiliate_id }) => (
                    <>
                      <Text>
                        {recipient_email ?? (affiliate_id ? nameOf(affiliate_id) : t("code.ALL"))}
                      </Text>
                      <Text isSmall isSubtle>
                        {reason}
                      </Text>
                    </>
                  ),
                },
                {
                  label: t("promotions.used"),
                  isNumber: true,
                  cell: ({ used, usage_limit }) =>
                    usage_limit ? `${used} / ${usage_limit}` : used,
                },
                { label: t("offers.endsAt"), cell: ({ expires_at }) => dateTime(expires_at) },
                isEditor && {
                  label: t("common.actions"),
                  cell: ({ id: code_id, code }) => (
                    <ConfirmButton
                      button={t("common.delete")}
                      title={t("promotions.deleteCode", { code })}
                      description={t("promotions.deleteCodeText")}
                      disabled={isRunning}
                      onConfirm={() =>
                        run(
                          () => remove(`promotions/${id}/codes/${code_id}`),
                          t("promotions.codeDeleted"),
                        )
                      }
                    />
                  ),
                },
              ]}
            />
            <Pager list={list} count={count} />
          </>
        )}
      </Ready>
    </Panel>
  );
}

/** A promotion and its codes. */
export function PromotionPage() {
  const texts = useText();
  const { t, dateTime, words, money } = texts;
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const { mayWrite } = useSession();
  const { time_zone } = useStore();
  const loaded = useApi<{ promotion: Promotion }>(`promotions/${id}`);
  const { isRunning, run } = useAction(loaded.reload);
  const removal = useAction(() => navigate("/promotions"));
  const isEditor = mayWrite("promotions");
  return (
    <Ready of={loaded}>
      {({ promotion }) => {
        const { name, status, minimum_amount, minimum_currency } = promotion;
        const isActive = status === "ACTIVE";
        const save = (changes: object, success = t("promotions.saved")) =>
          run(
            () => post(`promotions/${id}`, { ...promotionInput(promotion), ...changes }),
            success,
          );
        const targets = promotion.products.length + promotion.category_ids.length;
        return (
          <Page
            title={name}
            back={{ to: "/promotions", label: t("menu.promotions") }}
            mark={<Status code={stateOf(isActive, promotion)} />}
            actions={
              isEditor && (
                <>
                  <Button
                    variant={isActive ? "secondary" : "primary"}
                    disabled={isRunning}
                    onClick={() =>
                      void save(
                        { status: isActive ? "DRAFT" : "ACTIVE" },
                        t(isActive ? "offers.stopped" : "offers.started"),
                      )
                    }
                  >
                    {t(isActive ? "offers.stop" : "offers.start")}
                  </Button>
                  <FormDrawer
                    button={t("common.edit")}
                    title={name}
                    onSubmit={(values) => save(readPromotion(values, time_zone))}
                  >
                    <PromotionFields promotion={promotion} />
                  </FormDrawer>
                  <ConfirmButton
                    button={t("common.delete")}
                    title={t("promotions.delete")}
                    description={t("promotions.deleteText")}
                    disabled={removal.isRunning}
                    onConfirm={() =>
                      removal.run(() => remove(`promotions/${id}`), t("promotions.deleted"))
                    }
                  />
                </>
              )
            }
          >
            <Panel>
              <Facts
                facts={[
                  [t("promotions.discount"), discountOf(texts, promotion)],
                  [t("promotions.appliesTo"), words(promotion.applies_to)],
                  [
                    t("promotions.targets"),
                    targets > 0
                      ? t("promotions.targetCount", { count: targets })
                      : t("promotions.allStore"),
                  ],
                  [
                    t("promotions.minimum"),
                    minimum_amount && minimum_currency
                      ? money(minimum_amount, minimum_currency)
                      : "–",
                  ],
                  [t("offers.startsAt"), dateTime(promotion.starts_at)],
                  [t("offers.endsAt"), dateTime(promotion.ends_at)],
                  [
                    t("promotions.used"),
                    promotion.usage_limit
                      ? `${promotion.used} / ${promotion.usage_limit}`
                      : promotion.used,
                  ],
                ]}
              />
            </Panel>
            {!promotion.is_automatic && (
              <Codes id={id} isEditor={isEditor} onDone={loaded.reload} />
            )}
          </Page>
        );
      }}
    </Ready>
  );
}

import { useState } from "react";
import {
  Button,
  DataTable,
  fileText,
  FormDrawer,
  Input,
  Page,
  Panel,
  post,
  Ready,
  useAction,
  useApi,
} from "@moduler/sdk/admin";
import type { DayResult, VariantMargin } from "./answers.ts";
import { useText } from "./text.ts";

const SPEND_COLUMNS = "day,channel,amount,currency_code";

/** Two days, as `YYYY-MM-DD`. */
interface Period {
  from: string;
  to: string;
}

/** What the store earned on each day of a period. */
interface Results extends Period {
  currency_code: string;
  /** Where it buys advertising. The title of what no module knows is null. */
  channels: { name: string; title: string | null }[];
  days: DayResult[];
}

/** @param value How many times the advertising brings its cost. @returns It with two decimals. */
const ratio = (value: number | null) => (value === null ? "–" : value.toFixed(2));

/** What each product earns, and the ad performance it needs. */
function Products() {
  const { t, money } = useText();
  const economics = useApi<{
    variants: VariantMargin[];
    currency_code: string;
    settings: { marginFloorPercent: number };
  }>("reporting/economics");
  const amount = (value: number) => money(value, economics.data!.currency_code);
  return (
    <Panel
      title={t("economics.title")}
      actions={
        <Button asChild>
          <a href="/admin/reporting/economics?format=csv" download>
            {t("common.exportCsv")}
          </a>
        </Button>
      }
    >
      <Ready of={economics}>
        {({ variants, settings }) => (
          <DataTable
            rows={variants}
            rowKey={(row) => row.variantId}
            empty={t("economics.none")}
            columns={[
              { label: t("common.product"), cell: (row) => row.title },
              { label: t("economics.price"), isNumber: true, cell: (row) => amount(row.price) },
              { label: t("economics.cost"), isNumber: true, cell: (row) => amount(row.cogs) },
              {
                label: t("economics.fees"),
                isNumber: true,
                cell: (row) => amount(row.paymentFees),
              },
              {
                label: t("economics.returns"),
                isNumber: true,
                cell: (row) => amount(row.returnAllowance),
              },
              {
                label: t("economics.margin"),
                isNumber: true,
                cell: (row) => {
                  const isLow = row.contributionMarginPercent < settings.marginFloorPercent;
                  return (
                    <span className={isLow ? "text-danger" : undefined}>
                      {amount(row.contributionMargin)} ({row.contributionMarginPercent} %)
                      {isLow && ` ${t("economics.low")}`}
                    </span>
                  );
                },
              },
              {
                label: t("economics.breakEvenRoas"),
                isNumber: true,
                cell: (row) => ratio(row.breakEvenRoas),
              },
              {
                label: t("economics.breakEvenCpa"),
                isNumber: true,
                cell: (row) => amount(row.breakEvenCpa),
              },
              {
                label: t("economics.targetRoas"),
                isNumber: true,
                cell: (row) => ratio(row.targetRoas),
              },
            ]}
          />
        )}
      </Ready>
    </Panel>
  );
}

/** What each day earned, once advertising is paid. */
function Days() {
  const { t, money, words, day: dayText } = useText();
  // The server knows which day it is for the store, so it chooses the first period.
  const [chosen, setChosen] = useState<Period | null>(null);
  const query = chosen ? `from=${chosen.from}&to=${chosen.to}&` : "";
  const pnl = useApi<Results>(`reporting/days?${query}`);
  const channels = pnl.data?.channels ?? [];
  const { from, to } = chosen ?? pnl.data ?? { from: "", to: "" };
  const amount = (value: number) => money(value, pnl.data!.currency_code);
  const { run } = useAction(pnl.reload);
  const day = (label: string, value: string, onChange: (value: string) => void) => (
    <Input
      type="date"
      aria-label={label}
      value={value}
      required
      onChange={(event) => event.target.value && onChange(event.target.value)}
      className="w-auto"
    />
  );
  return (
    <Panel
      title={t("pnl.title")}
      actions={
        <>
          {day(t("pnl.from"), from, (value) => setChosen({ from: value, to }))}
          {day(t("pnl.to"), to, (value) => setChosen({ from, to: value }))}
          <FormDrawer
            button={t("pnl.enter")}
            title={t("pnl.enterTitle")}
            description={t("pnl.enterText")}
            fields={[
              { name: "day", label: t("pnl.day"), type: "date", value: to },
              {
                name: "channel",
                label: t("pnl.channel"),
                type: "select",
                options: channels.map(({ name }) => name),
                optionLabel: (channel) =>
                  channels.find(({ name }) => name === channel)?.title ?? words("OTHER"),
              },
              { name: "amount", label: t("common.amount"), type: "number", min: 0, step: "any" },
              {
                name: "currency_code",
                label: t("common.currency"),
                value: pnl.data?.currency_code,
              },
            ]}
            onSubmit={(row) =>
              run(
                () =>
                  post("reporting/ad-spend", { rows: [{ ...row, amount: Number(row.amount) }] }),
                t("pnl.saved"),
              )
            }
          />
          <FormDrawer
            button={t("pnl.import")}
            title={t("pnl.import")}
            description={t("pnl.importText", { columns: SPEND_COLUMNS })}
            fields={[{ name: "file", label: t("common.file"), type: "file" }]}
            onSubmit={(_values, form) =>
              run(
                async () => post("reporting/ad-spend", { csv: await fileText(form) }),
                t("pnl.imported"),
              )
            }
          />
          <Button asChild>
            <a href={`/admin/reporting/days?${query}format=csv`} download>
              {t("common.exportCsv")}
            </a>
          </Button>
        </>
      }
    >
      <Ready of={pnl}>
        {({ days }) => (
          <DataTable
            rows={days}
            rowKey={(row) => row.day}
            empty={t("pnl.none")}
            columns={[
              { label: t("pnl.day"), cell: (row) => dayText(row.day) },
              { label: t("pnl.orders"), isNumber: true, cell: (row) => row.orders },
              { label: t("pnl.revenue"), isNumber: true, cell: (row) => amount(row.revenue) },
              { label: t("pnl.products"), isNumber: true, cell: (row) => amount(row.cogs) },
              { label: t("pnl.shipping"), isNumber: true, cell: (row) => amount(row.shipping) },
              { label: t("pnl.refunds"), isNumber: true, cell: (row) => amount(row.refunds) },
              { label: t("pnl.fees"), isNumber: true, cell: (row) => amount(row.paymentFees) },
              { label: t("pnl.ads"), isNumber: true, cell: (row) => amount(row.totalAdSpend) },
              { label: t("pnl.mer"), isNumber: true, cell: (row) => ratio(row.mer) },
              {
                label: t("pnl.profit"),
                isNumber: true,
                cell: (row) => (
                  <span className={row.contributionProfit < 0 ? "text-danger" : undefined}>
                    {amount(row.contributionProfit)}
                  </span>
                ),
              },
              {
                label: t("pnl.cause"),
                cell: (row) => (
                  <div className="flex items-start gap-2">
                    {row.note?.cause}
                    <FormDrawer
                      button={row.note ? t("common.edit") : t("pnl.explain")}
                      title={t("pnl.explainTitle", { day: dayText(row.day) })}
                      fields={[
                        {
                          name: "cause",
                          label: t("pnl.cause"),
                          type: "textarea",
                          value: row.note?.cause,
                        },
                      ]}
                      onSubmit={({ cause }) =>
                        run(
                          () => post("reporting/days/notes", { day: row.day, cause }),
                          t("pnl.noteSaved"),
                        )
                      }
                    />
                  </div>
                ),
              },
            ]}
          />
        )}
      </Ready>
    </Panel>
  );
}

/** Margins and daily results, in the currency of the store's main region. */
export default function ResultsPage() {
  const { t } = useText();
  return (
    <Page title={t("menu.economics")}>
      <Days />
      <Products />
    </Page>
  );
}

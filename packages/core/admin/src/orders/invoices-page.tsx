import { useState } from "react";
import { useSession } from "../account/session";
import type { InvoiceRow } from "../server";
import { InvoiceTable } from "./invoice-table";
import {
  Button,
  DataTable,
  Input,
  Label,
  ListSearch,
  Page,
  Pager,
  Panel,
  Ready,
  useApi,
  useList,
  useText,
} from "../ui";

interface VatRow {
  country_code: string;
  rate: number;
  currency_code: string;
  net: number;
  vat: number;
}

/** The VAT to declare in each country, for a period. */
function Vat() {
  const { t, money } = useText();
  // The server knows which day it is for the store, so it chooses the first period.
  const [chosen, setChosen] = useState<{ from: string; to: string } | null>(null);
  const query = chosen ? `from=${chosen.from}&to=${chosen.to}&` : "";
  const totals = useApi<{ from: string; to: string; totals: VatRow[] }>(`vat?${query}`);
  const { from, to } = chosen ?? totals.data ?? { from: "", to: "" };
  const period = { from, to };
  return (
    <Panel
      title={t("invoices.vat")}
      actions={
        <>
          {(["from", "to"] as const).map((name) => (
            <Label key={name} className="flex items-center gap-2">
              {t(`common.${name}`)}
              <Input
                type="date"
                className="w-auto"
                value={period[name]}
                onChange={({ target }) =>
                  target.value && setChosen({ ...period, [name]: target.value })
                }
              />
            </Label>
          ))}
          <Button asChild>
            <a href={`/admin/vat?${query}format=csv`} download>
              {t("common.exportCsv")}
            </a>
          </Button>
        </>
      }
    >
      <Ready of={totals}>
        {(data) => (
          <DataTable
            rows={data.totals}
            rowKey={(row) => `${row.country_code}-${row.currency_code}-${row.rate}`}
            empty={t("invoices.none")}
            columns={[
              { label: t("invoices.country"), cell: (row) => row.country_code.toUpperCase() },
              { label: t("invoices.rate"), cell: (row) => `${row.rate} %` },
              {
                label: t("invoices.net"),
                isNumber: true,
                cell: (row) => money(row.net, row.currency_code),
              },
              {
                label: t("invoices.vatAmount"),
                isNumber: true,
                cell: (row) => money(row.vat, row.currency_code),
              },
            ]}
          />
        )}
      </Ready>
    </Panel>
  );
}

/** Every invoice and credit note, and the VAT they add up to. */
export function InvoicesPage() {
  const { t } = useText();
  const { mayRead } = useSession();
  const list = useList();
  const loaded = useApi<{ invoices: InvoiceRow[]; count: number }>(`invoices?${list.query}`);
  return (
    <Page title={t("menu.invoices")}>
      {mayRead("vat") && <Vat />}
      <Panel title={t("invoices.all")}>
        <ListSearch
          list={list}
          label={t("invoices.search")}
          choices={[
            { name: "type", label: t("invoices.type"), options: ["INVOICE", "CREDIT_NOTE"] },
          ]}
          hasDays
        />
        <Ready of={loaded}>
          {({ invoices, count }) => (
            <>
              <InvoiceTable invoices={invoices} withOrder />
              <Pager list={list} count={count} />
            </>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}

import { type FormEvent, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useSession, useStore } from "../account/session";
import { smallestOf } from "../catalog/variant-fields";
import { ProductPicker } from "../catalog/variant-picker";
import type { Sale } from "../server";
import { periodFields, readPeriod } from "./period-fields";
import { stateOf } from "./periods";
import {
  Button,
  ConfirmButton,
  DataTable,
  Facts,
  FormDrawer,
  formValues,
  Input,
  Page,
  Panel,
  post,
  Ready,
  remove,
  Status,
  Text,
  useAction,
  useApi,
  useLeaveWarning,
  useText,
} from "../ui";

/** A price of a sale, as the server takes it. */
type SalePrice = Pick<Sale["prices"][number], "variant_id" | "currency_code" | "amount">;

/** What a sale sells: a variant with what is known of its prices. */
interface Row {
  variant_id: string;
  product_id: string;
  name: string;
  /** By currency. */
  prices: Readonly<Record<string, { amount: number; usual: number | null }>>;
}

/** @param sale A sale. @returns Its variants, each with all its prices. */
function rowsOf({ prices }: Sale): Row[] {
  const rows = new Map<string, Row>();
  for (const price of prices) {
    const { variant_id, product_id, currency_code, amount, usual, title, sku, product_title } =
      price;
    const name = [product_title, title !== product_title && title, sku].filter(Boolean).join(" · ");
    const row = rows.get(variant_id) ?? { variant_id, product_id, name, prices: {} };
    rows.set(variant_id, {
      ...row,
      prices: { ...row.prices, [currency_code]: { amount, usual } },
    });
  }
  return [...rows.values()];
}

/** The prices of a sale, which are typed in all at once. */
function SalePrices(props: {
  sale: Sale;
  isEditor: boolean;
  isRunning: boolean;
  save: (prices: SalePrice[]) => Promise<boolean>;
}) {
  const { sale, isEditor, isRunning, save } = props;
  const { t, money } = useText();
  const { price_currencies } = useStore();
  const [rows, setRows] = useState(() => rowsOf(sale));
  const [hasChanges, setChanged] = useState(false);
  useLeaveWarning(hasChanges);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (event.target !== event.currentTarget) return;
    const prices = Object.entries(formValues(event.currentTarget)).map(([name, amount]) => {
      const [variant_id, currency_code] = name.split("|") as [string, string];
      return { variant_id, currency_code, amount: Number(amount) };
    });
    // Those of the currencies that are not typed in any more stay, in case one comes back.
    const kept = sale.prices
      .filter(({ currency_code }) => !price_currencies.includes(currency_code))
      .filter(({ variant_id }) => rows.some((row) => row.variant_id === variant_id))
      .map(({ variant_id, currency_code, amount }) => ({ variant_id, currency_code, amount }));
    if (await save([...prices, ...kept])) setChanged(false);
  };
  return (
    <Panel
      title={t("sales.prices")}
      actions={
        isEditor && (
          <ProductPicker
            hasVariants
            button={t("sales.add")}
            chosen={new Set(rows.map(({ variant_id }) => variant_id))}
            onPick={({ variant_id, product_id, title }) => {
              setChanged(true);
              const row = { variant_id: variant_id!, product_id, name: title, prices: {} };
              setRows((all) => [...all, row]);
            }}
          />
        )
      }
    >
      <form onSubmit={submit} onChange={() => setChanged(true)} className="divide-line divide-y">
        <DataTable
          rows={rows}
          rowKey={({ variant_id }) => variant_id}
          empty={t("sales.empty")}
          columns={[
            {
              label: t("common.product"),
              cell: ({ product_id, name }) => (
                <Link to={`/products/${product_id}`} className="link">
                  {name}
                </Link>
              ),
            },
            ...price_currencies.map((currency) => ({
              label: currency.toUpperCase(),
              cell: ({ variant_id, name, prices }: Row) => (
                <>
                  <Input
                    {...{ type: "number", min: 0, step: smallestOf(currency) }}
                    className="max-w-32"
                    disabled={!isEditor}
                    name={`${variant_id}|${currency}`}
                    defaultValue={prices[currency]?.amount}
                    aria-label={t("sales.priceOf", { name, currency: currency.toUpperCase() })}
                  />
                  {typeof prices[currency]?.usual === "number" && (
                    <Text isSmall isSubtle>
                      {t("sales.usual", { price: money(prices[currency].usual, currency) })}
                    </Text>
                  )}
                </>
              ),
            })),
            isEditor && {
              label: t("common.actions"),
              cell: ({ variant_id, name }) => (
                <Button
                  aria-label={t("common.removeOne", { name })}
                  onClick={() => {
                    setChanged(true);
                    setRows((all) => all.filter((row) => row.variant_id !== variant_id));
                  }}
                >
                  {t("common.remove")}
                </Button>
              ),
            },
          ]}
        />
        {isEditor && (rows.length > 0 || hasChanges) && (
          <div className="flex justify-end px-6 py-3">
            <Button type="submit" variant="primary" disabled={!hasChanges} isLoading={isRunning}>
              {t("common.save")}
            </Button>
          </div>
        )}
      </form>
    </Panel>
  );
}

/** A sale and its prices. */
export function SalePage() {
  const { t, dateTime } = useText();
  const { id } = useParams();
  const navigate = useNavigate();
  const { mayWrite } = useSession();
  const { time_zone } = useStore();
  const loaded = useApi<{ sale: Sale }>(`sales/${id}`);
  const { isRunning, run } = useAction(loaded.reload);
  const removal = useAction(() => navigate("/sales"));
  const isEditor = mayWrite("sales");
  return (
    <Ready of={loaded}>
      {({ sale }) => {
        const { name, is_active, starts_at, ends_at, updated_at } = sale;
        const known = {
          ...{ name, is_active, starts_at, ends_at },
          prices: sale.prices.map(({ variant_id, currency_code, amount }) => ({
            ...{ variant_id, currency_code, amount },
          })),
        };
        const save = (changes: Partial<typeof known>, success = t("sales.saved")) =>
          run(() => post(`sales/${id}`, { ...known, ...changes }), success);
        return (
          <Page
            title={name}
            back={{ to: "/sales", label: t("menu.sales") }}
            mark={<Status code={stateOf(is_active, sale)} />}
            actions={
              isEditor && (
                <>
                  <Button
                    variant={is_active ? "secondary" : "primary"}
                    disabled={isRunning}
                    onClick={() =>
                      void save(
                        { is_active: !is_active },
                        t(is_active ? "offers.stopped" : "offers.started"),
                      )
                    }
                  >
                    {t(is_active ? "offers.stop" : "offers.start")}
                  </Button>
                  <FormDrawer
                    button={t("common.edit")}
                    title={name}
                    fields={[
                      { name: "name", label: t("common.name"), value: name, maxLength: 200 },
                      ...periodFields(t, time_zone, sale),
                    ]}
                    onSubmit={(values) =>
                      save({ name: values.name, ...readPeriod(values, time_zone) })
                    }
                  />
                  <ConfirmButton
                    button={t("common.delete")}
                    title={t("sales.delete")}
                    description={t("sales.deleteText")}
                    disabled={removal.isRunning}
                    onConfirm={() => removal.run(() => remove(`sales/${id}`), t("sales.deleted"))}
                  />
                </>
              )
            }
          >
            <Panel>
              <Facts
                facts={[
                  [t("offers.startsAt"), dateTime(starts_at)],
                  [t("offers.endsAt"), dateTime(ends_at)],
                ]}
              />
            </Panel>
            <SalePrices
              key={updated_at}
              sale={sale}
              isEditor={isEditor}
              isRunning={isRunning}
              save={(prices) => save({ prices })}
            />
          </Page>
        );
      }}
    </Ready>
  );
}

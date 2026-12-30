import {
  ConfirmButton,
  DataTable,
  type Field,
  FormDrawer,
  Panel,
  post,
  Text,
  useAction,
} from "@moduler/sdk/admin";
import type { SupplierRates } from "./answers.ts";
import { useText } from "./text.ts";

/** The prices that the operators write. A supplier that gives its own has none. */
type Rates = NonNullable<SupplierRates>;
type Method = Rates["methods"][number];
type Days = Method["handling"];
type Price = Method["prices"][number];

const OTHERS = "*";
const daysText = ({ min, max }: Days) => (min === max ? `${min}` : `${min}-${max}`);

/**
 * Read a number of days, or two.
 *
 * @param text What was typed in, such as `2-5`.
 * @returns The days. What is not a number is refused by the server.
 */
function readDays(text: string): Days {
  const [min = "", max = min] = text.split("-");
  return { min: Number(min), max: Number(max) };
}

/** @param prices The prices of a method. @returns One line per price, as the form shows them. */
const linesOf = (prices: readonly Price[]) =>
  prices
    .map(({ countries, upToG, amount }) =>
      [...(countries.length > 0 ? countries : [OTHERS]), upToG, amount].join(" "),
    )
    .join("\n");

/**
 * Read the prices back from their lines. The server checks them.
 *
 * @param text The lines.
 * @returns The prices.
 */
function readPrices(text: string): Price[] {
  return text
    .split("\n")
    .map((line) => line.trim().toLowerCase().split(/\s+/))
    .filter((words) => words.length > 1)
    .map((words) => ({
      countries: words.slice(0, -2).filter((country) => country !== OTHERS),
      upToG: Number(words.at(-2)),
      amount: Number(words.at(-1)!.replace(",", ".")),
    }));
}

/**
 * Make the code of a new method from its name.
 *
 * @param name The name.
 * @param known The codes that are taken.
 * @returns A code that no other method has.
 */
function codeFrom(name: string, known: readonly string[]): string {
  const slug =
    name
      .normalize("NFKD")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "")
      .slice(0, 40) || "method";
  let code = slug;
  for (let number = 2; known.includes(code); number += 1) code = `${slug}-${number}`;
  return code;
}

/** The shipping prices that the operators write: those of the store, or those of a supplier without an API. */
export function PricesPanel(props: {
  rates: Rates;
  /** The currency of each country that the store sells to. */
  currencies: Readonly<Record<string, string>>;
  isExternal: boolean;
  onDone: () => void;
}) {
  const { rates, currencies, isExternal, onDone } = props;
  const { methods } = rates;
  const { t, money, nameOf } = useText();
  const { isRunning, run } = useAction(onDone);
  const save = (changed: Method[]) =>
    run(
      () => post(`product-physical/suppliers/${rates.supplier_id}/rates`, { methods: changed }),
      t("delivery.pricesSaved"),
    );
  const fieldsOf = (method?: Method): Field[] => [
    { name: "name", label: t("common.name"), value: method?.name },
    {
      name: "handling",
      label: t("delivery.handling"),
      hint: t("delivery.daysHint"),
      value: method && daysText(method.handling),
    },
    {
      name: "transit",
      label: t("delivery.transit"),
      hint: t("delivery.daysHint"),
      value: method && daysText(method.transit),
    },
    {
      name: "prices",
      label: t("delivery.priceLines"),
      type: "textarea",
      hint: t("delivery.priceLinesHint"),
      value: method && linesOf(method.prices),
    },
  ];
  const read = (values: Record<string, string>, code: string): Method => ({
    code,
    name: values.name ?? "",
    handling: readDays(values.handling ?? ""),
    transit: readDays(values.transit ?? ""),
    prices: readPrices(values.prices ?? ""),
  });
  const everyCurrency = [...new Set(Object.values(currencies))];
  /** A price for several countries is the same amount in the currency of each one. */
  const priceText = ({ countries, upToG, amount }: Price) => {
    const names = countries.map((code) => nameOf("region", code)).join(", ");
    const own = [...new Set(countries.map((code) => currencies[code] ?? everyCurrency[0]!))];
    const amounts = (own.length > 0 ? own : everyCurrency).map((code) => money(amount, code));
    const weight = t("delivery.upTo", { weight: upToG });
    return `${names || t("delivery.others")}, ${weight}: ${amounts.join(" / ")}`;
  };
  return (
    <Panel
      title={t("delivery.prices")}
      actions={
        <FormDrawer
          button={t("delivery.addMethod")}
          title={t("delivery.addMethod")}
          fields={fieldsOf()}
          onSubmit={(values) => {
            const code = codeFrom(
              values.name ?? "",
              methods.map((method) => method.code),
            );
            return save([...methods, read(values, code)]);
          }}
        />
      }
    >
      <DataTable
        rows={methods}
        empty=""
        rowKey={({ code }) => code}
        columns={[
          { label: t("common.name"), cell: ({ name }) => name },
          { label: t("delivery.handling"), cell: ({ handling }) => daysText(handling) },
          { label: t("delivery.transit"), cell: ({ transit }) => daysText(transit) },
          {
            label: t("delivery.priceLines"),
            cell: ({ prices }) => (
              <ul>
                {prices.map((price) => (
                  <li key={linesOf([price])}>{priceText(price)}</li>
                ))}
              </ul>
            ),
          },
          {
            label: t("common.actions"),
            cell: (method) => (
              <div className="flex flex-wrap gap-2">
                <FormDrawer
                  button={t("common.edit")}
                  title={t("delivery.editMethod")}
                  fields={fieldsOf(method)}
                  onSubmit={(values) =>
                    save(methods.map((one) => (one === method ? read(values, one.code) : one)))
                  }
                />
                {methods.length > 1 && (
                  <ConfirmButton
                    button={t("setup.remove")}
                    title={t("delivery.removeTitle", { name: method.name })}
                    description={t("delivery.removeText")}
                    disabled={isRunning}
                    onConfirm={() => save(methods.filter((one) => one !== method))}
                  />
                )}
              </div>
            ),
          },
        ]}
      />
      <Text className="px-6 py-4 text-subtle">
        {isExternal
          ? t("delivery.pricesSupplier", { supplier: rates.supplier })
          : t("delivery.pricesOwn")}
      </Text>
    </Panel>
  );
}

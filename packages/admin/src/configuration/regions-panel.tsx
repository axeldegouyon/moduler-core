import type { RegionSetup } from "@moduler/contracts";
import type { SetupPanelProps } from "./shared";
import {
  Button,
  ConfirmButton,
  DataTable,
  FormDrawer,
  FormField,
  Panel,
  SchemaFormField,
  Text,
  useText,
} from "../ui";

type Payment = { name: string; title: string };

/** @param region A region. @returns Its countries and their VAT, as the form shows them. */
const linesOf = ({ countries, vatRates, reducedVatRates }: RegionSetup) =>
  countries
    .map((country) => [country, vatRates[country], reducedVatRates[country]].join(" ").trim())
    .join("\n");

/**
 * Make the id of a new region from its name.
 *
 * @param name The name.
 * @param known The ids that are taken.
 * @returns An id that no other region has.
 */
function idFrom(name: string, known: readonly string[]): string {
  const slug =
    name
      .normalize("NFKD")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, "-")
      .replaceAll(/^-+|-+$/g, "")
      .slice(0, 40) || "region";
  let id = slug;
  for (let number = 2; known.includes(id); number += 1) id = `${slug}-${number}`;
  return id;
}

/**
 * Read a region back from its form. The server checks it.
 *
 * @param form The form.
 * @param id The id of the region.
 * @returns The region. A country without a rate has none, which the server refuses.
 */
function readRegion(form: FormData, id: string): RegionSetup {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const rows = text("countries")
    .split("\n")
    .map((line) =>
      line
        .trim()
        .toLowerCase()
        .split(/[\s:;]+/, 3),
    )
    .filter(([country]) => country);
  /** @param column Where the rate is on each line. @returns It, by country. */
  const ratesAt = (column: 1 | 2) =>
    Object.fromEntries(
      rows.flatMap((row) => {
        const rate = row[column]?.replace("%", "").replace(",", ".");
        return rate ? [[row[0]!, Number(rate)]] : [];
      }),
    );
  return {
    id,
    name: text("name"),
    currency: text("currency").toLowerCase(),
    defaultLocale: text("defaultLocale"),
    countries: rows.map(([country]) => country!),
    vatRates: ratesAt(1),
    reducedVatRates: ratesAt(2),
    paymentProviders: form.getAll("paymentProviders").map(String),
  };
}

/** What an operator says about a region. */
function RegionFields(props: { region?: RegionSetup; locales: string[]; payments: Payment[] }) {
  const { region, locales, payments } = props;
  const { t, nameOf } = useText();
  return (
    <>
      <FormField field={{ name: "name", label: t("common.name"), value: region?.name }} />
      <FormField
        field={{
          name: "countries",
          label: t("setup.countries"),
          type: "textarea",
          hint: t("setup.countriesHint"),
          value: region && linesOf(region),
        }}
      />
      <FormField
        field={{ name: "currency", label: t("setup.currency"), value: region?.currency }}
      />
      <FormField
        field={{
          name: "defaultLocale",
          label: t("common.language"),
          type: "select",
          options: locales,
          optionLabel: (code) => nameOf("language", code),
          value: region?.defaultLocale,
        }}
      />
      <SchemaFormField
        field={{
          key: "paymentProviders",
          type: "choices",
          options: payments.map(({ name }) => name),
          isOptional: true,
        }}
        optionLabel={(name) => payments.find((payment) => payment.name === name)!.title}
        label={t("setup.payments")}
        value={region?.paymentProviders ?? []}
        currencies={[]}
      />
      <Text isSmall isSubtle>
        {t("setup.paymentsHint")}
      </Text>
    </>
  );
}

/** Where the store sells, with the currency, the VAT and the payments of each place. */
export function RegionsPanel(props: SetupPanelProps & { payments: Payment[] }) {
  const { payments, setup, isRunning, save } = props;
  const { regions, locales, defaultRegion } = setup;
  const { t, nameOf } = useText();
  const titleOf = (name: string) => payments.find((one) => one.name === name)?.title ?? name;
  return (
    <Panel
      title={t("setup.regions")}
      actions={
        <FormDrawer
          button={t("setup.addRegion")}
          title={t("setup.addRegion")}
          onSubmit={({ name = "" }, form) => {
            const id = idFrom(
              name,
              regions.map((region) => region.id),
            );
            return save({ regions: [...regions, readRegion(new FormData(form), id)] });
          }}
        >
          <RegionFields locales={locales} payments={payments} />
        </FormDrawer>
      }
    >
      <DataTable
        rows={regions}
        empty=""
        columns={[
          {
            label: t("common.name"),
            cell: ({ id, name }) => (id === defaultRegion ? `${name} · ${t("setup.main")}` : name),
          },
          {
            label: t("setup.countries"),
            cell: ({ countries, vatRates, reducedVatRates }) =>
              countries
                .map((code) => {
                  const rates = [vatRates[code], reducedVatRates[code]];
                  const known = rates.filter((rate) => rate !== undefined);
                  return `${nameOf("region", code)} (${known.join(" % / ")} %)`;
                })
                .join(", "),
          },
          { label: t("common.currency"), cell: ({ currency }) => currency.toUpperCase() },
          {
            label: t("common.language"),
            cell: ({ defaultLocale }) => nameOf("language", defaultLocale),
          },
          {
            label: t("setup.payments"),
            cell: ({ paymentProviders }) =>
              paymentProviders.map(titleOf).join(", ") || t("setup.allPayments"),
          },
          {
            label: t("common.actions"),
            cell: (region) => (
              <div className="flex flex-wrap gap-2">
                <FormDrawer
                  button={t("common.edit")}
                  title={t("setup.editRegion")}
                  onSubmit={(_values, form) => {
                    const changed = readRegion(new FormData(form), region.id);
                    return save({
                      regions: regions.map((one) => (one.id === region.id ? changed : one)),
                    });
                  }}
                >
                  <RegionFields region={region} locales={locales} payments={payments} />
                </FormDrawer>
                {region.id !== defaultRegion && (
                  <>
                    <Button disabled={isRunning} onClick={() => save({ defaultRegion: region.id })}>
                      {t("setup.makeMain")}
                    </Button>
                    <ConfirmButton
                      button={t("setup.remove")}
                      title={t("setup.removeRegionTitle", { name: region.name })}
                      description={t("setup.removeRegionText")}
                      disabled={isRunning}
                      onConfirm={() =>
                        save({ regions: regions.filter(({ id }) => id !== region.id) })
                      }
                    />
                  </>
                )}
              </div>
            ),
          },
        ]}
      />
      <Text className="px-6 py-4 text-subtle">
        {t("setup.main")}: {t("setup.defaultText")}
      </Text>
    </Panel>
  );
}

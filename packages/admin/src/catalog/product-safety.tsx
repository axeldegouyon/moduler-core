import type { Product } from "../server";
import type { SaveProduct } from "./product-texts";
import {
  Button,
  ConfirmButton,
  DataTable,
  Facts,
  type Field,
  FormDrawer,
  Panel,
  post,
  remove,
  Text,
  useAction,
  useText,
} from "../ui";

const WARNING = "warning:";

/** What the parts about the law receive. */
interface PartProps {
  product: Product;
  locales: readonly string[];
  isEditor: boolean;
}

/** Who makes a product, and how to use it safely: the law asks to show it. */
export function ProductSafety(props: PartProps & { save: SaveProduct }) {
  const { product, locales, isEditor, save } = props;
  const { t, dateTime, nameOf } = useText();
  const { safety } = product;
  const fields: Field[] = [
    { name: "manufacturer_name", label: t("safety.manufacturer") },
    {
      ...{ name: "manufacturer_address", label: t("safety.manufacturerAddress") },
      ...{ type: "textarea", hint: t("safety.addressHint") },
    },
    { name: "manufacturer_country", label: t("safety.manufacturerCountry"), maxLength: 2 },
    {
      ...{ name: "responsible_person_name", label: t("safety.responsible") },
      ...{ required: false, hint: t("safety.responsibleHint") },
    },
    {
      ...{ name: "responsible_person_address", label: t("safety.responsibleAddress") },
      ...{ type: "textarea", required: false },
    },
    { name: "identifier", label: t("safety.identifier") },
  ];
  const submit = (values: Record<string, string>) => {
    const entries = Object.entries(values);
    const isWarning = ([name]: [string, string]) => name.startsWith(WARNING);
    return save(
      {
        safety: {
          ...Object.fromEntries(entries.filter((entry) => !isWarning(entry))),
          manufacturer_country: values.manufacturer_country?.toLowerCase(),
          warnings: Object.fromEntries(
            entries.filter(isWarning).map(([name, text]) => [name.slice(WARNING.length), text]),
          ),
        },
      },
      t("safety.saved"),
    );
  };
  return (
    <Panel
      title={t("safety.title")}
      actions={
        isEditor && (
          <FormDrawer
            button={safety ? t("common.edit") : t("safety.fill")}
            title={t("safety.formTitle")}
            description={t("safety.formText")}
            fields={[
              ...fields.map((field) => ({
                ...field,
                value: safety?.[field.name as "manufacturer_name"],
              })),
              ...locales.map((locale): Field => ({
                ...{ name: `${WARNING}${locale}`, label: t("safety.warnings", { locale }) },
                ...{ type: "textarea", value: safety?.warnings[locale] },
              })),
            ]}
            onSubmit={submit}
          />
        )
      }
    >
      {safety ? (
        <Facts
          facts={[
            [t("safety.manufacturer"), safety.manufacturer_name],
            [t("safety.country"), nameOf("region", safety.manufacturer_country)],
            [t("safety.identifier"), safety.identifier],
            [t("safety.checkedAt"), dateTime(safety.verified_at)],
          ]}
        />
      ) : (
        <Text className="px-6 py-4">{t("safety.missing")}</Text>
      )}
    </Panel>
  );
}

/** What the store claims about a product. Customers see a claim once it is approved. */
export function ProductClaims(props: PartProps & { onDone: () => void }) {
  const { product, locales, isEditor, onDone } = props;
  const { t, dateTime } = useText();
  const { isRunning, run } = useAction(onDone);
  const claimFields = (claim?: Product["claims"][number]): Field[] => [
    { name: "claim_text", label: t("claims.claim"), value: claim?.claim_text, maxLength: 200 },
    {
      ...{ name: "evidence_ref", label: t("claims.evidence"), value: claim?.evidence_ref },
      ...{ required: false, hint: t("claims.evidenceHint"), maxLength: 200 },
    },
  ];
  return (
    <Panel
      title={t("claims.title")}
      actions={
        isEditor && (
          <FormDrawer
            button={t("claims.add")}
            title={t("claims.add")}
            description={t("claims.addText")}
            fields={[
              ...claimFields(),
              {
                ...{ name: "locale", label: t("common.language"), type: "select" },
                ...{ options: locales, optionLabel: (locale) => locale },
              },
            ]}
            onSubmit={({ evidence_ref = null, ...claim }) => {
              const body = { ...claim, evidence_ref };
              return run(() => post(`products/${product.id}/claims`, body), t("claims.added"));
            }}
          />
        )
      }
    >
      <DataTable
        rows={product.claims}
        empty={t("claims.none")}
        columns={[
          { label: t("claims.claim"), cell: (row) => row.claim_text },
          { label: t("common.language"), cell: (row) => row.locale },
          { label: t("claims.evidence"), cell: (row) => row.evidence_ref ?? t("common.missing") },
          { label: t("claims.approvedAt"), cell: (row) => dateTime(row.approved_at) },
          isEditor && {
            label: t("common.actions"),
            cell: (row) => (
              <div className="flex flex-wrap gap-2">
                {!row.approved_at && (
                  <Button
                    disabled={isRunning || !row.evidence_ref}
                    onClick={() =>
                      void run(() => post(`claims/${row.id}/approve`), t("claims.approved"))
                    }
                  >
                    {t("claims.approve")}
                  </Button>
                )}
                <FormDrawer
                  button={t("common.edit")}
                  title={t("claims.edit")}
                  description={t("claims.editText")}
                  fields={claimFields(row)}
                  onSubmit={({ claim_text, evidence_ref = null }) =>
                    run(
                      () => post(`claims/${row.id}`, { claim_text, evidence_ref }),
                      t("claims.saved"),
                    )
                  }
                />
                <ConfirmButton
                  button={t("common.delete")}
                  title={t("claims.deleteTitle")}
                  description={t("claims.deleteText")}
                  disabled={isRunning}
                  onConfirm={() => run(() => remove(`claims/${row.id}`), t("claims.deleted"))}
                />
              </div>
            ),
          },
        ]}
      />
    </Panel>
  );
}

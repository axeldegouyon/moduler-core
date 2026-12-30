import { useState } from "react";
import {
  AccountFields,
  ConfirmButton,
  DataTable,
  FormDrawer,
  FormField,
  Labelled,
  Panel,
  post,
  readAccount,
  Select,
  Status,
  Text,
  useAction,
} from "@moduler/sdk/admin";
import type { Suppliers } from "./answers.ts";
import { useText } from "./text.ts";

type Supplier = Suppliers["suppliers"][number];
type Connector = Suppliers["connectors"][number];

/**
 * Read what the operator typed in about a supplier.
 *
 * @param form The form.
 * @param connector The connector of the supplier.
 * @returns The body of the request.
 */
function readSupplier(form: HTMLFormElement, connector: Connector | undefined) {
  const data = new FormData(form);
  return {
    name: data.get("name"),
    ship_from_country: String(data.get("ship_from_country")).trim().toLowerCase(),
    ...readAccount(data, connector ?? { fields: [], secrets: [] }),
  };
}

/** The name, the country and the account of a supplier. */
function SupplierFields(props: { supplier?: Supplier; connector: Connector | undefined }) {
  const { supplier, connector } = props;
  const { t } = useText();
  return (
    <>
      <FormField field={{ name: "name", label: t("common.name"), value: supplier?.name }} />
      <FormField
        field={{
          name: "ship_from_country",
          label: t("suppliers.country"),
          value: supplier?.ship_from_country,
        }}
      />
      {connector && (
        <AccountFields
          key={connector.key}
          folder={`supplier-${connector.key}`}
          fields={connector.fields}
          values={supplier?.settings ?? {}}
          secrets={connector.secrets.map((secret) => ({
            ...secret,
            is_set: supplier?.known_secrets.includes(secret.name) ?? false,
          }))}
        />
      )}
    </>
  );
}

/** The form of a new supplier: its connector says what else it needs. */
function NewSupplierFields({ connectors }: { connectors: Connector[] }) {
  const { t } = useText();
  const [key, setKey] = useState(connectors[0]?.key);
  const connector = connectors.find((entry) => entry.key === key);
  return (
    <>
      <Labelled label={t("suppliers.connector")} hint={t("suppliers.connectorHint")}>
        {(id) => (
          <Select
            id={id}
            name="adapter_key"
            value={key}
            onChange={({ target }) => setKey(target.value)}
          >
            {connectors.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.title}
              </option>
            ))}
          </Select>
        )}
      </Labelled>
      <SupplierFields connector={connector} />
    </>
  );
}

/** The external suppliers of the store, and the one that gets its orders. */
export function SuppliersPanel(props: {
  suppliers: Supplier[];
  connectors: Connector[];
  onDone: () => void;
}) {
  const { suppliers, connectors, onDone } = props;
  const { t } = useText();
  const { isRunning, run } = useAction(onDone);
  const connectorOf = (key: unknown) => connectors.find((entry) => entry.key === key);
  const keysOf = ({ adapter_key, missing_secrets }: Supplier) => {
    if (missing_secrets.length > 0) {
      return t("suppliers.missingKeys", { names: missing_secrets.join(", ") });
    }
    return connectorOf(adapter_key)?.secrets.length
      ? t("suppliers.allKeys")
      : t("suppliers.noKeys");
  };
  return (
    <Panel
      title={t("suppliers.title")}
      actions={
        <FormDrawer
          button={t("suppliers.add")}
          title={t("suppliers.add")}
          description={t("suppliers.addText")}
          isPrimary
          onSubmit={({ adapter_key }, form) =>
            run(
              () =>
                post("product-physical/suppliers", {
                  ...readSupplier(form, connectorOf(adapter_key)),
                  adapter_key,
                }),
              t("suppliers.added"),
            )
          }
        >
          <NewSupplierFields connectors={connectors} />
        </FormDrawer>
      }
    >
      <DataTable
        rows={suppliers}
        empty={t("suppliers.none")}
        columns={[
          { label: t("common.name"), cell: ({ name }) => name },
          {
            label: t("suppliers.connector"),
            cell: ({ adapter_key }) => connectorOf(adapter_key)?.title ?? adapter_key,
          },
          {
            label: t("suppliers.country"),
            cell: ({ ship_from_country }) => ship_from_country.toUpperCase(),
          },
          { label: t("suppliers.keys"), cell: keysOf },
          {
            label: t("common.status"),
            cell: ({ is_active }) => <Status code={is_active ? "ACTIVE" : "OFF"} />,
          },
          {
            label: t("common.actions"),
            cell: (supplier) => (
              <div className="flex gap-2">
                <FormDrawer
                  button={t("common.edit")}
                  title={t("suppliers.edit")}
                  onSubmit={(_values, form) =>
                    run(
                      () =>
                        post(
                          `product-physical/suppliers/${supplier.id}`,
                          readSupplier(form, connectorOf(supplier.adapter_key)),
                        ),
                      t("suppliers.saved"),
                    )
                  }
                >
                  <SupplierFields
                    supplier={supplier}
                    connector={connectorOf(supplier.adapter_key)}
                  />
                </FormDrawer>
                {!supplier.is_active && (
                  <ConfirmButton
                    button={t("suppliers.activate")}
                    title={t("suppliers.activateTitle", { name: supplier.name })}
                    description={t("suppliers.activateText")}
                    disabled={isRunning}
                    onConfirm={() =>
                      run(
                        () => post(`product-physical/suppliers/${supplier.id}/activate`),
                        t("suppliers.activated"),
                      )
                    }
                  />
                )}
              </div>
            ),
          },
        ]}
      />
      <Text className="px-6 py-4 text-subtle">{t("suppliers.intro")}</Text>
    </Panel>
  );
}

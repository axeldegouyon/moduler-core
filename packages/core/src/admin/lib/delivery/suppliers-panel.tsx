import { Text } from "@medusajs/ui";
import type { SchemaField } from "@modulerjs/config";
import { useId, useState } from "react";
import { api, useAction } from "../ui/api";
import { AccountFields, readAccount } from "../ui/account-fields";
import { useText } from "../ui/text";
import { ConfirmButton, DataTable, FormDrawer, FormField, Panel, Status } from "../ui/components";

export interface Supplier {
  id: string;
  name: string;
  adapter_key: string;
  ship_from_country: string;
  settings: Record<string, unknown>;
  is_active: boolean;
  known_secrets: string[];
  missing_secrets: string[];
}

export interface Connector {
  key: string;
  title: string;
  fields: SchemaField[];
  secrets: { name: string; isRequired: boolean }[];
}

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
  const id = useId();
  const [key, setKey] = useState(connectors[0]?.key);
  const connector = connectors.find((entry) => entry.key === key);
  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="txt-small">
          {t("suppliers.connector")}
        </label>
        <select
          id={id}
          name="adapter_key"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          aria-describedby={`${id}-hint`}
          className="rounded-md border bg-ui-bg-field px-2 py-1.5 text-sm"
        >
          {connectors.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {entry.title}
            </option>
          ))}
        </select>
        <Text id={`${id}-hint`} size="xsmall" className="text-ui-fg-subtle">
          {t("suppliers.connectorHint")}
        </Text>
      </div>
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
          primary
          onSubmit={({ adapter_key }, form) =>
            run(
              () =>
                api("suppliers", {
                  method: "POST",
                  body: { ...readSupplier(form, connectorOf(adapter_key)), adapter_key },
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
                        api(`suppliers/${supplier.id}`, {
                          method: "POST",
                          body: readSupplier(form, connectorOf(supplier.adapter_key)),
                        }),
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
                        () => api(`suppliers/${supplier.id}/activate`, { method: "POST" }),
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
      <Text size="small" className="px-6 py-4 text-ui-fg-subtle">
        {t("suppliers.intro")}
      </Text>
    </Panel>
  );
}

import { useState } from "react";
import {
  Button,
  Choice,
  DataTable,
  fileText,
  FormDrawer,
  Panel,
  post,
  Ready,
  useAction,
  useApi,
  useStore,
} from "@moduler/sdk/admin";
import type { SupplierPage, Suppliers } from "./answers.ts";
import { useText } from "./text.ts";

const COLUMNS = "sku,supplier_sku,unit_cost,currency_code,stock";

/** The supplier's products and shipping methods, with the ways to refresh them. */
export function CatalogPanel() {
  const { t, dateTime, money } = useText();
  const { currencies } = useStore();
  const suppliers = useApi<Suppliers>("product-physical/suppliers");
  const [chosen, setChosen] = useState<string>();
  // The active supplier comes first.
  const supplierId = chosen ?? suppliers.data?.suppliers[0]?.id;
  const supplier = useApi<{ supplier: SupplierPage }>(
    supplierId
      ? `product-physical/supplier?supplier_id=${supplierId}`
      : "product-physical/supplier",
  );
  const { isRunning, run } = useAction(supplier.reload);
  const sync = (what: "rates" | "catalog") => () =>
    run(
      () => post("product-physical/supplier/sync", { what, supplier_id: supplierId }),
      t("supplierPage.synced"),
    );
  return (
    <Panel
      title={supplier.data?.supplier?.name ?? t("supplierPage.supplier")}
      actions={
        <>
          {suppliers.data && suppliers.data.suppliers.length > 1 && (
            <Choice
              label={t("supplierPage.supplier")}
              value={supplierId ?? ""}
              options={suppliers.data.suppliers.map(({ id }) => id)}
              optionLabel={(id) =>
                suppliers.data!.suppliers.find((one) => one.id === id)?.name ?? id
              }
              onChange={setChosen}
            />
          )}
          <Button disabled={isRunning} onClick={sync("rates")}>
            {t("supplierPage.syncRates")}
          </Button>
          <Button disabled={isRunning} onClick={sync("catalog")}>
            {t("supplierPage.syncStock")}
          </Button>
          <FormDrawer
            button={t("supplierPage.map")}
            title={t("supplierPage.mapTitle")}
            fields={[
              { name: "sku", label: t("products.sku") },
              { name: "supplier_sku", label: t("supplierPage.supplierSku") },
              {
                name: "unit_cost",
                label: t("supplierPage.unitCost"),
                type: "number",
                min: 0,
                step: "any",
              },
              { name: "currency_code", label: t("common.currency"), value: currencies[0] },
              {
                name: "stock",
                label: t("supplierPage.stock"),
                type: "number",
                min: 0,
                required: false,
              },
            ]}
            onSubmit={(values) =>
              run(
                () =>
                  post("product-physical/supplier/products", {
                    supplier_id: supplierId,
                    products: [{ ...values, stock: values.stock ?? null }],
                  }),
                t("supplierPage.mapped"),
              )
            }
          />
          <FormDrawer
            button={t("supplierPage.import")}
            title={t("supplierPage.importTitle")}
            description={t("supplierPage.importText", { columns: COLUMNS })}
            fields={[{ name: "file", label: t("common.file"), type: "file" }]}
            onSubmit={(_values, form) =>
              run(async () => {
                const csv = await fileText(form);
                await post("product-physical/supplier/products", { supplier_id: supplierId, csv });
              }, t("supplierPage.imported"))
            }
          />
        </>
      }
    >
      <Ready of={supplier}>
        {({ supplier: found }) => (
          <>
            <DataTable
              rows={found.products}
              empty={t("supplierPage.noProducts")}
              columns={[
                { label: t("products.sku"), cell: (row) => row.sku ?? "–" },
                { label: t("supplierPage.supplierSku"), cell: (row) => row.supplier_sku },
                {
                  label: t("supplierPage.unitCost"),
                  cell: (row) => money(row.unit_cost, row.currency_code),
                },
                { label: t("common.updated"), cell: (row) => dateTime(row.synced_at) },
              ]}
            />
            <DataTable
              rows={found.shipping_methods}
              empty={t("supplierPage.noMethods")}
              columns={[
                { label: t("supplierPage.method"), cell: (row) => row.name },
                { label: t("supplierPage.code"), cell: (row) => row.code },
                {
                  label: t("supplierPage.offered"),
                  cell: (row) => (row.is_active ? t("common.yes") : t("common.no")),
                },
                { label: t("supplierPage.rates"), cell: (row) => row.rates.length },
                { label: t("common.updated"), cell: (row) => dateTime(row.rates[0]?.synced_at) },
              ]}
            />
          </>
        )}
      </Ready>
    </Panel>
  );
}

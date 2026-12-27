import { Text } from "@medusajs/ui";
import { api, useAction, useApi } from "../ui/api";
import { DataTable, FormDrawer, Panel, Ready } from "../ui/components";
import { useText } from "../ui/text";
import type { SupplierAnswer } from "./catalog-panel";

const COLUMNS = "sku,unit_cost,currency_code";

/** What each product costs a store that ships its orders itself. */
export function CostsPanel() {
  const { t, money, dateTime } = useText();
  const loaded = useApi<SupplierAnswer>("supplier");
  const { run } = useAction(loaded.reload);
  const save = (body: object) =>
    run(() => api("supplier/products", { method: "POST", body }), t("delivery.costSaved"));
  return (
    <Panel
      title={t("delivery.costs")}
      actions={
        <>
          <FormDrawer
            button={t("delivery.setCost")}
            title={t("delivery.setCost")}
            fields={[
              { name: "sku", label: t("supplierPage.sku") },
              {
                name: "unit_cost",
                label: t("supplierPage.unitCost"),
                type: "number",
                min: 0,
                step: "any",
              },
              { name: "currency_code", label: t("common.currency"), value: "eur" },
            ]}
            onSubmit={(product) => save({ products: [product] })}
          />
          <FormDrawer
            button={t("supplierPage.import")}
            title={t("supplierPage.import")}
            description={t("supplierPage.importText", { columns: COLUMNS })}
            fields={[{ name: "file", label: t("common.file"), type: "file" }]}
            onSubmit={async (_values, form) =>
              save({ csv: await (new FormData(form).get("file") as File).text() })
            }
          />
        </>
      }
    >
      <Ready of={loaded}>
        {({ supplier }) => (
          <DataTable
            // Zero is a cost that nobody has said yet.
            rows={(supplier?.products ?? []).filter(({ unit_cost }) => Number(unit_cost) > 0)}
            empty={t("delivery.noCosts")}
            columns={[
              { label: t("supplierPage.sku"), cell: (row) => row.supplier_sku },
              {
                label: t("supplierPage.unitCost"),
                cell: (row) => money(row.unit_cost, row.currency_code),
              },
              { label: t("common.updated"), cell: (row) => dateTime(row.synced_at) },
            ]}
          />
        )}
      </Ready>
      <Text size="small" className="px-6 py-4 text-ui-fg-subtle">
        {t("delivery.costsText")}
      </Text>
    </Panel>
  );
}

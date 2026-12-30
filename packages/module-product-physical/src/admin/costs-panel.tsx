import {
  DataTable,
  fileText,
  FormDrawer,
  Panel,
  post,
  Ready,
  Text,
  useAction,
  useApi,
  useStore,
} from "@moduler/sdk/admin";
import type { SupplierPage } from "./answers.ts";
import { useText } from "./text.ts";

const COLUMNS = "sku,unit_cost,currency_code";

/** What each product costs a store that ships its orders itself. */
export function CostsPanel() {
  const { t, money, dateTime } = useText();
  const { currencies } = useStore();
  const loaded = useApi<{ supplier: SupplierPage }>("product-physical/supplier");
  const { run } = useAction(loaded.reload);
  const save = (body: object) =>
    run(() => post("product-physical/supplier/products", body), t("delivery.costSaved"));
  return (
    <Panel
      title={t("delivery.costs")}
      actions={
        <>
          <FormDrawer
            button={t("delivery.setCost")}
            title={t("delivery.setCost")}
            fields={[
              { name: "sku", label: t("products.sku") },
              {
                name: "unit_cost",
                label: t("supplierPage.unitCost"),
                type: "number",
                min: 0,
                step: "any",
              },
              { name: "currency_code", label: t("common.currency"), value: currencies[0] },
            ]}
            onSubmit={(product) => save({ products: [product] })}
          />
          <FormDrawer
            button={t("supplierPage.import")}
            title={t("supplierPage.import")}
            description={t("supplierPage.importText", { columns: COLUMNS })}
            fields={[{ name: "file", label: t("common.file"), type: "file" }]}
            onSubmit={async (_values, form) => save({ csv: await fileText(form) })}
          />
        </>
      }
    >
      <Ready of={loaded}>
        {({ supplier }) => (
          <DataTable
            // Zero is a cost that nobody has said yet.
            rows={supplier.products.filter(({ unit_cost }) => Number(unit_cost) > 0)}
            empty={t("delivery.noCosts")}
            columns={[
              { label: t("products.sku"), cell: (row) => row.sku ?? row.supplier_sku },
              {
                label: t("supplierPage.unitCost"),
                cell: (row) => money(row.unit_cost, row.currency_code),
              },
              { label: t("common.updated"), cell: (row) => dateTime(row.synced_at) },
            ]}
          />
        )}
      </Ready>
      <Text className="px-6 py-4 text-subtle">{t("delivery.costsText")}</Text>
    </Panel>
  );
}

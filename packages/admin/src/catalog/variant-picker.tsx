import { useState } from "react";
import type { ProductList } from "../server";
import { Button, DataTable, Drawer, Input, Ready, useApi, useText } from "../ui";

/** A variant that was chosen, or a product as a whole. */
export interface Picked {
  product_id: string;
  /** Undefined when products are chosen. */
  variant_id?: string;
  title: string;
}

/** Opens the products, to choose some of them one after the other. */
export function ProductPicker(props: {
  button: string;
  /** Whether each variant is chosen on its own. */
  hasVariants?: boolean;
  /** Those that are chosen already, by id. */
  chosen: ReadonlySet<string>;
  onPick: (picked: Picked) => void;
}) {
  const { button, hasVariants, chosen, onPick } = props;
  const { t } = useText();
  const [isOpen, setOpen] = useState(false);
  const [text, setText] = useState("");
  const query = new URLSearchParams({ q: text, limit: "20" });
  const loaded = useApi<ProductList>(isOpen ? `products?${query}` : null);
  const rowsOf = ({ products }: ProductList): Picked[] =>
    products.flatMap(({ id, title, variants }) =>
      hasVariants
        ? variants.map((variant) => ({
            ...{ product_id: id, variant_id: variant.id },
            title: variants.length > 1 ? `${title} · ${variant.title}` : title,
          }))
        : [{ product_id: id, title }],
    );
  return (
    <Drawer
      isOpen={isOpen}
      onOpenChange={setOpen}
      title={button}
      trigger={<Button>{button}</Button>}
      footer={
        <Button variant="primary" onClick={() => setOpen(false)}>
          {t("common.done")}
        </Button>
      }
    >
      <div className="border-b px-6 py-4">
        <Input
          type="search"
          aria-label={t("products.search")}
          placeholder={t("products.search")}
          value={text}
          maxLength={200}
          onChange={({ target }) => setText(target.value)}
        />
      </div>
      <Ready of={loaded}>
        {(data) => (
          <DataTable
            rows={rowsOf(data)}
            rowKey={({ variant_id, product_id }) => variant_id ?? product_id}
            empty={t("products.none")}
            columns={[
              { label: t("common.product"), cell: ({ title }) => title },
              {
                label: t("common.actions"),
                cell: (row) => (
                  <Button
                    disabled={chosen.has(row.variant_id ?? row.product_id)}
                    aria-label={t("common.addOne", { name: row.title })}
                    onClick={() => onPick(row)}
                  >
                    {t("common.add")}
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Ready>
    </Drawer>
  );
}

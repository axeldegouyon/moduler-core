import { useStore } from "../account/session";
import type { Product, Variant } from "../server";
import { OptionFields, readOptions } from "./options-form";
import type { SaveProduct } from "./product-texts";
import { readVariant, VariantFields } from "./variant-fields";
import { inputOf, withOptions } from "./variants";
import { ConfirmButton, DataTable, FormDrawer, Panel, Text, useText } from "../ui";

/** What a product sells: its options and its variants, with their prices and what is left. */
export function ProductVariants(props: { product: Product; isEditor: boolean; save: SaveProduct }) {
  const { product, isEditor, save } = props;
  const { t, money } = useText();
  const { default_locale, price_currencies } = useStore();
  const { variants, options } = product;
  const isSingle = options.length === 0;
  const saveOptions = (values: Record<string, string>) => {
    const typed = readOptions(values, options, default_locale);
    return save({
      options: typed.map(({ from: _from, values: words, ...option }) => ({
        ...option,
        values: words.map(({ value, translations }) => ({ value, translations })),
      })),
      variants: withOptions(product, typed, "is_complete" in values),
    });
  };
  const pricesOf = ({ prices }: Variant) =>
    prices
      .filter(({ min_quantity }) => min_quantity === 1)
      .filter(({ currency_code }) => price_currencies.includes(currency_code))
      .map(({ amount, currency_code }) => money(amount, currency_code))
      .join(" · ");
  return (
    <Panel
      title={t("productPage.variants")}
      actions={
        isEditor && (
          <>
            <FormDrawer
              button={t("productPage.options")}
              title={t("productPage.options")}
              description={t("productPage.optionsText")}
              onSubmit={saveOptions}
            >
              <OptionFields options={options} />
            </FormDrawer>
            {(!isSingle || variants.length === 0) && (
              <FormDrawer
                button={t("productPage.addVariant")}
                title={t("productPage.addVariant")}
                onSubmit={(values) =>
                  save({ variants: [...variants.map(inputOf), readVariant(values)] })
                }
              >
                <VariantFields product={product} />
              </FormDrawer>
            )}
          </>
        )
      }
    >
      <DataTable
        rows={variants}
        empty={t("productPage.noVariant")}
        columns={[
          {
            label: t("common.name"),
            cell: ({ title, components }) => (
              <>
                <Text>{isSingle && title === "Default" ? t("productPage.single") : title}</Text>
                {components.map(({ variant_id, quantity, sku, title: part }) => (
                  <Text key={variant_id} isSmall isSubtle>
                    {quantity} × {sku ?? part}
                  </Text>
                ))}
              </>
            ),
          },
          { label: t("products.sku"), cell: ({ sku }) => sku ?? "–" },
          {
            label: t("productPage.price"),
            cell: (variant) => pricesOf(variant) || t("common.missing"),
          },
          {
            label: t("products.available"),
            isNumber: true,
            cell: ({ available }) => available ?? t("products.notCounted"),
          },
          isEditor && {
            label: t("common.actions"),
            cell: (variant) => (
              <div className="flex flex-wrap gap-2">
                <FormDrawer
                  button={t("common.edit")}
                  title={variant.title}
                  onSubmit={(values) =>
                    save({
                      variants: variants.map((one) =>
                        one.id === variant.id ? readVariant(values, one) : inputOf(one),
                      ),
                    })
                  }
                >
                  <VariantFields product={product} variant={variant} />
                </FormDrawer>
                {variants.length > 1 && (
                  <ConfirmButton
                    button={t("common.delete")}
                    title={t("productPage.deleteVariant", { name: variant.title })}
                    description={t("productPage.deleteVariantText")}
                    onConfirm={() =>
                      save({ variants: variants.filter((one) => one !== variant).map(inputOf) })
                    }
                  />
                )}
              </div>
            ),
          },
        ]}
      />
    </Panel>
  );
}

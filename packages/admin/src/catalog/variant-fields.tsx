import { decimalsOf } from "@moduler/contracts/browser";
import { X } from "lucide-react";
import { Fragment, useState } from "react";
import { useStore } from "../account/session";
import { Slot } from "../modules";
import type { Product, Variant } from "../server";
import { readModuleValues } from "./module-value";
import { ProductPicker } from "./variant-picker";
import { inputOf, type VariantInput } from "./variants";
import { Button, FormField, Input, Labelled, Select, Text, useText } from "../ui";

const OPTION = "option.";
const BASE = "price.";
const TIER = "tier.";
const PART = "part.";

/** @param currency A currency. @returns The smallest amount of it. */
export const smallestOf = (currency: string): number =>
  Number((10 ** -decimalsOf(currency)).toFixed(3));

/** The prices of a variant: one per currency that is typed in, then those of larger quantities. */
function PriceFields({ prices }: { prices: Variant["prices"] }) {
  const { t } = useText();
  const { price_currencies } = useStore();
  const [tiers, setTiers] = useState(() =>
    prices
      .filter(({ min_quantity }) => min_quantity > 1)
      .filter(({ currency_code }) => price_currencies.includes(currency_code))
      .map((price, key): { key: number; price?: typeof price } => ({ key, price })),
  );
  // A currency that is not typed in any more keeps its prices, in case it comes back.
  const others = prices
    .filter(({ currency_code }) => !price_currencies.includes(currency_code))
    .map((price, index) => ({ ...price, key: `kept${index}` }));
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-medium">{t("productPage.prices")}</legend>
      <div className="grid grid-cols-2 gap-3">
        {price_currencies.map((currency) => (
          <FormField
            key={currency}
            field={{
              ...{ name: `${BASE}${currency}`, label: currency.toUpperCase(), type: "number" },
              ...{ required: false, min: 0, step: smallestOf(currency) },
              value: prices.find((one) => one.currency_code === currency && one.min_quantity === 1)
                ?.amount,
            }}
          />
        ))}
      </div>
      {others.map(({ key, currency_code, min_quantity, amount }) =>
        min_quantity === 1 ? (
          <input key={key} type="hidden" name={`${BASE}${currency_code}`} value={amount} />
        ) : (
          <Fragment key={key}>
            <input type="hidden" name={`${TIER}${key}.quantity`} value={min_quantity} />
            <input type="hidden" name={`${TIER}${key}.currency`} value={currency_code} />
            <input type="hidden" name={`${TIER}${key}.amount`} value={amount} />
          </Fragment>
        ),
      )}
      {tiers.map(({ key, price }) => (
        <div key={key} className="flex items-end gap-2">
          <Labelled label={t("productPage.fromQuantity")}>
            {(id) => (
              <Input
                {...{ id, type: "number", min: 2, step: 1, required: true }}
                name={`${TIER}${key}.quantity`}
                defaultValue={price?.min_quantity}
              />
            )}
          </Labelled>
          <Labelled label={t("common.currency")}>
            {(id) => (
              <Select id={id} name={`${TIER}${key}.currency`} defaultValue={price?.currency_code}>
                {price_currencies.map((currency) => (
                  <option key={currency} value={currency}>
                    {currency.toUpperCase()}
                  </option>
                ))}
              </Select>
            )}
          </Labelled>
          <Labelled label={t("orderPage.unitPrice")}>
            {(id) => (
              <Input
                {...{ id, type: "number", min: 0, step: "any", required: true }}
                name={`${TIER}${key}.amount`}
                defaultValue={price?.amount}
              />
            )}
          </Labelled>
          <Button
            variant="transparent"
            aria-label={t("productPage.removeTier")}
            onClick={() => setTiers((all) => all.filter((tier) => tier.key !== key))}
          >
            <X size={16} aria-hidden />
          </Button>
        </div>
      ))}
      <Button
        className="self-start"
        onClick={() => setTiers((all) => [...all, { key: (all.at(-1)?.key ?? -1) + 1 }])}
      >
        {t("productPage.addTier")}
      </Button>
    </fieldset>
  );
}

/** What a bundle holds. A variant without parts is sold as it is. */
function PartFields(props: {
  parts: readonly { variant_id: string; quantity: number; name: string }[];
  /** The variant itself, which cannot be inside itself. */
  ownId?: string;
  onChange: (isBundle: boolean) => void;
}) {
  const { t } = useText();
  const [parts, setParts] = useState(props.parts);
  const change = (next: typeof parts) => {
    setParts(next);
    props.onChange(next.length > 0);
  };
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-medium">{t("productPage.parts")}</legend>
      <Text isSmall isSubtle>
        {t("productPage.partsHint")}
      </Text>
      {parts.map(({ variant_id, quantity, name }) => (
        <div key={variant_id} className="flex items-center gap-2">
          <Input
            {...{ type: "number", min: 1, max: 100, step: 1, required: true }}
            className="max-w-20"
            name={`${PART}${variant_id}`}
            defaultValue={quantity}
            aria-label={t("productPage.quantityOf", { name })}
          />
          <span className="flex-1">{name}</span>
          <Button
            variant="transparent"
            aria-label={t("common.removeOne", { name })}
            onClick={() => change(parts.filter((part) => part.variant_id !== variant_id))}
          >
            <X size={16} aria-hidden />
          </Button>
        </div>
      ))}
      <div>
        <ProductPicker
          hasVariants
          button={t("productPage.addPart")}
          chosen={new Set([...parts.map(({ variant_id }) => variant_id), props.ownId ?? ""])}
          onPick={({ variant_id, title }) =>
            change([...parts, { variant_id: variant_id!, quantity: 1, name: title }])
          }
        />
      </div>
    </fieldset>
  );
}

/** Everything about a variant, one that is there or a new one. */
export function VariantFields({ product, variant }: { product: Product; variant?: Variant }) {
  const { t } = useText();
  const { options } = product;
  const [isBundle, setBundle] = useState((variant?.components.length ?? 0) > 0);
  const parts = (variant?.components ?? []).map(({ variant_id, quantity, sku, title }) => ({
    ...{ variant_id, quantity, name: sku ?? title },
  }));
  return (
    <>
      {options.map(({ title, values }) => (
        <FormField
          key={title}
          field={{
            ...{ name: `${OPTION}${title}`, label: title, type: "select" },
            ...{ options: values.map(({ value }) => value), optionLabel: (value) => value },
            value: variant?.options[title],
          }}
        />
      ))}
      <FormField
        field={{
          ...{ name: "sku", label: t("products.sku"), value: variant?.sku },
          ...{ required: false, maxLength: 100, hint: t("productPage.skuHint") },
        }}
      />
      <Slot name="variant" {...{ product, variant, isBundle }} />
      <PriceFields prices={variant?.prices ?? []} />
      <PartFields parts={parts} ownId={variant?.id} onChange={setBundle} />
    </>
  );
}

/**
 * Read the form of a variant.
 *
 * @param values The form.
 * @param variant The variant; none for a new one.
 * @returns What the server takes.
 */
export function readVariant(
  values: Readonly<Record<string, string>>,
  variant?: Variant,
): VariantInput {
  const entries = Object.entries(values);
  /** @param prefix The start of a name. @returns The fields that have it, without it. */
  const under = (prefix: string) =>
    entries.flatMap(([name, value]) =>
      name.startsWith(prefix) ? [[name.slice(prefix.length), value] as const] : [],
    );
  const components = under(PART).map(([variant_id, quantity]) => ({
    ...{ variant_id, quantity: Number(quantity) },
  }));
  return {
    ...(variant && inputOf(variant)),
    options: Object.fromEntries(under(OPTION)),
    sku: values.sku ?? null,
    prices: [
      ...under(BASE).map(([currency_code, amount]) => ({
        ...{ currency_code, min_quantity: 1, amount: Number(amount) },
      })),
      ...under(TIER).flatMap(([name, quantity]) => {
        const [key, field] = name.split(".");
        if (field !== "quantity") return [];
        return {
          currency_code: values[`${TIER}${key}.currency`]!,
          min_quantity: Number(quantity),
          amount: Number(values[`${TIER}${key}.amount`]),
        };
      }),
    ],
    components,
    modules: readModuleValues(entries),
  };
}

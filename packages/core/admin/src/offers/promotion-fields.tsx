import { X } from "lucide-react";
import { useState } from "react";
import { useStore } from "../account/session";
import { ProductPicker } from "../catalog/variant-picker";
import { pathsOf } from "../catalog/tree";
import type { Category, Promotion } from "../server";
import { periodFields, readPeriod } from "./period-fields";
import {
  Button,
  CheckField,
  type Field,
  FormField,
  Labelled,
  Select,
  Text,
  useApi,
  useText,
} from "../ui";

const PRODUCT = "product:";
const CATEGORY = "category:";

/** What a promotion is limited to; the whole store when nothing is chosen. */
function TargetFields({ promotion }: { promotion?: Promotion }) {
  const { t } = useText();
  const { data } = useApi<{ categories: Category[] }>("categories");
  const [products, setProducts] = useState(promotion?.products ?? []);
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-medium">{t("promotions.targets")}</legend>
      <Text isSmall isSubtle>
        {t("promotions.targetsHint")}
      </Text>
      {pathsOf(data?.categories ?? []).map(({ id, path }) => (
        <CheckField
          key={id}
          name={`${CATEGORY}${id}`}
          label={path}
          isChecked={promotion?.category_ids.includes(id) ?? false}
        />
      ))}
      {products.map(({ product_id: id, product_title: name }) => (
        <div key={id} className="flex items-center gap-2">
          <input type="hidden" name={`${PRODUCT}${id}`} value="on" />
          <span className="flex-1">{name}</span>
          <Button
            variant="transparent"
            aria-label={t("common.removeOne", { name })}
            onClick={() => setProducts((all) => all.filter((one) => one.product_id !== id))}
          >
            <X size={16} aria-hidden />
          </Button>
        </div>
      ))}
      <div>
        <ProductPicker
          button={t("promotions.addProduct")}
          chosen={new Set(products.map(({ product_id }) => product_id))}
          onPick={({ product_id, title }) =>
            setProducts((all) => [...all, { product_id, product_title: title }])
          }
        />
      </div>
    </fieldset>
  );
}

/** Everything about a promotion, one that is there or a new one. */
export function PromotionFields({ promotion }: { promotion?: Promotion }) {
  const { t, words } = useText();
  const { currencies, time_zone } = useStore();
  const [kind, setKind] = useState<string>(promotion?.kind ?? "PERCENT");
  const isPercent = kind === "PERCENT";
  const upper = (currency: string) => currency.toUpperCase();
  const fields: Field[] = [
    {
      ...{ name: "value", type: "number", min: 0.001, step: "any" },
      ...{ value: promotion?.value, max: isPercent ? 100 : undefined },
      label: t(isPercent ? "promotions.percent" : "common.amount"),
    },
    ...(isPercent
      ? []
      : [
          {
            ...{ name: "currency_code", label: t("common.currency"), type: "select" as const },
            ...{ options: currencies, optionLabel: upper, value: promotion?.currency_code },
          },
        ]),
    {
      ...{ name: "applies_to", label: t("promotions.appliesTo"), type: "select" },
      ...{ options: ["ITEMS", "SHIPPING"], value: promotion?.applies_to },
    },
    {
      ...{ name: "is_automatic", label: t("promotions.isAutomatic"), type: "checkbox" },
      ...{ value: promotion?.is_automatic ?? false, hint: t("promotions.isAutomaticHint") },
    },
    ...periodFields(t, time_zone, promotion),
    {
      ...{ name: "minimum_amount", type: "number", min: 0, step: "any", required: false },
      ...{ label: t("promotions.minimum"), value: promotion?.minimum_amount },
    },
    {
      ...{ name: "minimum_currency", label: t("promotions.minimumCurrency"), type: "select" },
      ...{ options: currencies, optionLabel: upper, value: promotion?.minimum_currency },
    },
    {
      ...{ name: "usage_limit", type: "number", min: 1, step: 1, required: false },
      ...{ label: t("promotions.limit"), value: promotion?.usage_limit },
      hint: t("promotions.limitHint"),
    },
  ];
  return (
    <>
      <FormField
        field={{ name: "name", label: t("common.name"), value: promotion?.name, maxLength: 200 }}
      />
      <Labelled label={t("promotions.kind")}>
        {(id) => (
          <Select id={id} name="kind" value={kind} onChange={({ target }) => setKind(target.value)}>
            {["PERCENT", "FIXED"].map((one) => (
              <option key={one} value={one}>
                {words(one)}
              </option>
            ))}
          </Select>
        )}
      </Labelled>
      {fields.map((field) => (
        <FormField key={field.name} field={field} />
      ))}
      <TargetFields promotion={promotion} />
    </>
  );
}

/** @param values The form. @param prefix What starts a name. @returns The ids after it. */
const idsIn = (values: Readonly<Record<string, string>>, prefix: string): string[] =>
  Object.keys(values).flatMap((name) =>
    name.startsWith(prefix) ? [name.slice(prefix.length)] : [],
  );

/**
 * Read the form of a promotion.
 *
 * @param values The form.
 * @param timeZone The one of the store.
 * @returns What the server takes, but its status.
 */
export const readPromotion = (values: Readonly<Record<string, string>>, timeZone: string) => ({
  ...{ name: values.name, kind: values.kind, value: Number(values.value) },
  currency_code: values.currency_code ?? null,
  applies_to: values.applies_to,
  is_automatic: "is_automatic" in values,
  minimum_amount: Number(values.minimum_amount) || null,
  minimum_currency: Number(values.minimum_amount) ? values.minimum_currency : null,
  usage_limit: Number(values.usage_limit) || null,
  product_ids: idsIn(values, PRODUCT),
  category_ids: idsIn(values, CATEGORY),
  ...readPeriod(values, timeZone),
});

/** @param promotion A promotion. @returns It as the server takes it, unchanged. */
export const promotionInput = ({
  products,
  id: _id,
  created_at: _created,
  updated_at: _updated,
  used: _used,
  ...values
}: Promotion) => ({ ...values, product_ids: products.map(({ product_id }) => product_id) });

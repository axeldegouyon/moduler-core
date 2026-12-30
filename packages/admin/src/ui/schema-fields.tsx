import type { SchemaField } from "@moduler/contracts";
import { useId, useState } from "react";
import { Label, Select, Text } from "./basics";
import { CheckField, FormField } from "./components";
import { useText } from "./text";

/** How the price of a shipping method is set. */
type ShippingPrice =
  | { type: "pass_through" }
  | { type: "markup"; percent: number; fixed: number }
  | { type: "flat"; amount: number };

const SHIPPING_PRICES = ["pass_through", "markup", "flat"] as const;

interface FieldProps {
  field: SchemaField;
  label: string;
  value: unknown;
  currencies: readonly string[];
  /** Names an option; Moduler's own word for its code by default. */
  optionLabel?: (option: string) => string;
}

/** How a shipping method is priced, with the amounts that this way needs. */
function ShippingPriceField({ field, label, value }: FieldProps) {
  const { t, words } = useText();
  const id = useId();
  const price = value as ShippingPrice;
  const [type, setType] = useState<ShippingPrice["type"]>(price.type);
  const number = (name: string, text: string, amount: number) => (
    <FormField
      field={{
        name: `${field.key}.${name}`,
        label: text,
        value: amount,
        type: "number",
        min: 0,
        step: "any",
      }}
    />
  );
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      <Label htmlFor={id}>{t("settings.priceType")}</Label>
      <Select
        id={id}
        name={`${field.key}.type`}
        value={type}
        onChange={(event) => setType(event.target.value as ShippingPrice["type"])}
      >
        {SHIPPING_PRICES.map((option) => (
          <option key={option} value={option}>
            {words(option)}
          </option>
        ))}
      </Select>
      {type === "markup" && (
        <>
          {number("percent", t("settings.percent"), price.type === "markup" ? price.percent : 0)}
          {number("fixed", t("settings.fixed"), price.type === "markup" ? price.fixed : 0)}
        </>
      )}
      {type === "flat" &&
        number("amount", t("settings.amount"), price.type === "flat" ? price.amount : 0)}
    </fieldset>
  );
}

/** @param place A country or a currency. @param nameOf Names it. @returns What an operator reads. */
const placeName = (place: string, nameOf: ReturnType<typeof useText>["nameOf"]): string =>
  place.length === 2 ? nameOf("region", place) : place.toUpperCase();

/** The input of a value, whatever its type. `readField` reads it back. */
export function SchemaFormField(props: FieldProps) {
  const { field, label, value, currencies } = props;
  const { key, type, options = [], isOptional } = field;
  const { t, words, nameOf } = useText();
  const { optionLabel = words } = props;
  switch (type) {
    case "boolean":
      return <CheckField name={key} label={label} isChecked={value === true} />;
    case "choice":
      return (
        <FormField field={{ name: key, label, type: "select", options, value: value as string }} />
      );
    case "choices":
      return (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{label}</legend>
          {options.map((option) => (
            <CheckField
              key={option}
              name={key}
              value={option}
              label={optionLabel(option)}
              isChecked={(value as string[]).includes(option)}
            />
          ))}
        </fieldset>
      );
    case "amounts":
      return currencies.map((currency) => (
        <FormField
          key={currency}
          field={{
            name: `${key}.${currency}`,
            label: `${label} (${currency.toUpperCase()})`,
            type: "number",
            min: 0,
            step: "any",
            required: false,
            hint: t("settings.amountHint"),
            value: (value as Record<string, number>)[currency],
          }}
        />
      ));
    case "factors":
      return options.map((place) => (
        <FormField
          key={place}
          field={{
            name: `${key}.${place}`,
            label: `${label} (${placeName(place, nameOf)})`,
            type: "number",
            min: 0,
            step: "any",
            required: false,
            value: (value as Record<string, number>)[place],
          }}
        />
      ));
    case "shippingPrice":
      return <ShippingPriceField {...props} />;
    case "numbers":
      return (
        <FormField
          field={{
            name: key,
            label,
            hint: t("settings.numbersHint"),
            value: (value as number[]).join(", "),
          }}
        />
      );
    default:
      return (
        <FormField
          field={{
            name: key,
            label,
            type,
            required: !isOptional,
            value: value as string | number | null,
            ...(type === "number" && { step: "any" as const }),
          }}
        />
      );
  }
}

/**
 * Read a value back from the form that asked for it. The server checks it.
 *
 * @param form The form.
 * @param field What was asked for.
 * @param currencies The currencies of the store.
 * @returns The value; null when it was left empty.
 */
export function readField(
  form: FormData,
  { key, type, options = [] }: SchemaField,
  currencies: readonly string[],
): unknown {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const number = (name: string) => (text(name) === "" ? null : Number(text(name)));
  switch (type) {
    case "boolean":
      return form.has(key);
    case "number":
      return number(key);
    case "numbers":
      return text(key)
        .split(/[\s,;]+/)
        .filter(Boolean)
        .map(Number);
    case "choices":
      return form.getAll(key);
    case "amounts":
    case "factors":
      return Object.fromEntries(
        (type === "amounts" ? currencies : options).flatMap((place) => {
          const amount = number(`${key}.${place}`);
          return amount === null ? [] : [[place, amount]];
        }),
      );
    case "shippingPrice": {
      const price = text(`${key}.type`);
      const parts = { pass_through: [], markup: ["percent", "fixed"], flat: ["amount"] }[price];
      return {
        type: price,
        ...Object.fromEntries((parts ?? []).map((part) => [part, number(`${key}.${part}`)])),
      };
    }
    default:
      return text(key) || null;
  }
}

/** A value as the operator reads it. */
export function SchemaValue(props: {
  field: SchemaField;
  value: unknown;
  /** The names of its options, when they are not words of Moduler. */
  titles?: Readonly<Record<string, string>>;
}) {
  const { field, value, titles = {} } = props;
  const { t, words, money, nameOf } = useText();
  const empty = <Text className="text-subtle">{t("settings.empty")}</Text>;
  if (value === null || value === undefined) return empty;
  switch (field.type) {
    case "boolean":
      return value ? t("settings.on") : t("settings.off");
    case "choice":
      return words(value as string);
    case "numbers":
      return (value as number[]).join(", ");
    case "choices": {
      const names = (value as string[]).map((name) => titles[name] ?? words(name));
      return names.length > 0 ? names.join(", ") : empty;
    }
    case "amounts": {
      const amounts = Object.entries(value as Record<string, number>);
      if (amounts.length === 0) return empty;
      return amounts.map(([currency, amount]) => money(amount, currency)).join(", ");
    }
    case "factors": {
      const factors = Object.entries(value as Record<string, number>);
      if (factors.length === 0) return empty;
      return factors.map(([place, one]) => `${placeName(place, nameOf)} × ${one}`).join(", ");
    }
    case "shippingPrice": {
      const price = value as ShippingPrice;
      const details = {
        pass_through: () => "",
        markup: () => ` (${"percent" in price ? `${price.percent} % + ${price.fixed}` : ""})`,
        flat: () => ` (${"amount" in price ? price.amount : ""})`,
      };
      return words(price.type) + details[price.type]();
    }
    default:
      return String(value);
  }
}

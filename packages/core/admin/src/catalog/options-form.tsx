import { X } from "lucide-react";
import { useState } from "react";
import { useStore } from "../account/session";
import type { Product } from "../server";
import type { TypedOption } from "./variants";
import { Button, CheckField, Input, Text, useText } from "../ui";

const START = "option.";

/** An option in the form. What is known of it is where its words come from. */
interface Row {
  key: number;
  known?: Product["options"][number];
  values: { key: number; known?: Product["options"][number]["values"][number] }[];
}

/** @param rows Rows. @returns The key of the next one. */
const nextKey = (rows: readonly { key: number }[]): number =>
  Math.max(-1, ...rows.map(({ key }) => key)) + 1;

/** A word in each language: the first one is that of the store. */
function WordFields(props: {
  name: string;
  label: string;
  word?: string;
  translations?: Readonly<Record<string, string>>;
}) {
  const { name, label, word, translations } = props;
  const { default_locale, edited_locales } = useStore();
  const { t } = useText();
  const others = edited_locales.filter((locale) => locale !== default_locale);
  return [default_locale, ...others].map((locale, index) => (
    <Input
      key={locale}
      name={`${name}.${locale}`}
      required={index === 0}
      maxLength={200}
      defaultValue={index === 0 ? word : translations?.[locale]}
      aria-label={`${label} (${locale})`}
      placeholder={index === 0 ? label : t("productPage.wordIn", { locale })}
    />
  ));
}

/** What someone chooses in a product, such as its size, with the values and their translations. */
export function OptionFields({ options }: { options: Product["options"] }) {
  const { t } = useText();
  const [rows, setRows] = useState<Row[]>(() =>
    options.map((known, key) => ({
      ...{ key, known },
      values: known.values.map((value, index) => ({ key: index, known: value })),
    })),
  );
  const change = (key: number, values: (row: Row) => Row["values"]) =>
    setRows((all) => all.map((row) => (row.key === key ? { ...row, values: values(row) } : row)));
  return (
    <>
      {rows.map(({ key, known, values }) => (
        <fieldset key={key} className="flex flex-col gap-3 rounded-lg border p-4">
          <legend className="px-1 font-medium">{known?.title ?? t("productPage.newOption")}</legend>
          <div className="flex items-start gap-2">
            <div className="flex flex-1 flex-col gap-2">
              <WordFields
                name={`${START}${key}.title`}
                label={t("productPage.optionName")}
                word={known?.title}
                translations={known?.translations}
              />
            </div>
            <Button onClick={() => setRows((all) => all.filter((row) => row.key !== key))}>
              {t("common.delete")}
            </Button>
          </div>
          <Text isStrong>{t("productPage.values")}</Text>
          {values.map((value) => (
            <div key={value.key} className="flex items-start gap-2">
              <div className="flex flex-1 flex-col gap-1">
                <WordFields
                  name={`${START}${key}.value.${value.key}`}
                  label={t("productPage.value")}
                  word={value.known?.value}
                  translations={value.known?.translations}
                />
              </div>
              <Button
                variant="transparent"
                disabled={values.length === 1}
                aria-label={t("common.removeOne", { name: value.known?.value ?? "" })}
                onClick={() => change(key, (row) => row.values.filter((one) => one !== value))}
              >
                <X size={16} aria-hidden />
              </Button>
            </div>
          ))}
          <Button
            className="self-start"
            onClick={() => change(key, (row) => [...row.values, { key: nextKey(row.values) }])}
          >
            {t("productPage.addValue")}
          </Button>
        </fieldset>
      ))}
      {rows.length < 5 && (
        <Button
          className="self-start"
          onClick={() => setRows((all) => [...all, { key: nextKey(all), values: [{ key: 0 }] }])}
        >
          {t("productPage.addOption")}
        </Button>
      )}
      <CheckField
        name="is_complete"
        label={t("productPage.isComplete")}
        hint={t("productPage.isCompleteHint")}
        isChecked
      />
    </>
  );
}

/**
 * Read the form of the options.
 *
 * @param values The form.
 * @param known The options, as they were when the form opened.
 * @param mainLocale The main language of the store.
 * @returns The options, each with the name that it had.
 */
export function readOptions(
  values: Readonly<Record<string, string>>,
  known: Product["options"],
  mainLocale: string,
): TypedOption[] {
  /** The words of each option and value, by its place in the form then by language. */
  const words = new Map<string, Record<string, string>>();
  for (const [name, text] of Object.entries(values)) {
    if (!name.startsWith(START)) continue;
    const end = name.lastIndexOf(".");
    const place = name.slice(START.length, end);
    words.set(place, { ...words.get(place), [name.slice(end + 1)]: text });
  }
  /** @param place A place. @returns The word of the store there, and its translations. */
  const read = (place: string) => {
    const { [mainLocale]: word = "", ...translations } = words.get(place)!;
    return { word, translations };
  };
  return [...words.keys()].flatMap((place) => {
    const [key, kind] = place.split(".");
    if (kind !== "title") return [];
    const option = known[Number(key)];
    const { word: title, translations } = read(place);
    const own = `${key}.value.`;
    return {
      ...{ from: option?.title, title, translations },
      values: [...words.keys()]
        .filter((one) => one.startsWith(own))
        .map((one) => {
          const { word: value, translations: said } = read(one);
          const from = option?.values[Number(one.slice(own.length))]?.value;
          return { from, value, translations: said };
        }),
    };
  });
}

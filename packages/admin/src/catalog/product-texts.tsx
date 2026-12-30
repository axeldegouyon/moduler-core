import { languageOf } from "@moduler/contracts/browser";
import { X } from "lucide-react";
import { useState } from "react";
import { useStore } from "../account/session";
import type { Product } from "../server";
import { type Attributes, readAttribute, typedAttribute } from "./attributes";
import { Button, DataTable, FormDrawer, Input, Panel, Text, useText } from "../ui";

/** What changes a product; false when it was refused. */
export type SaveProduct = (changes: Record<string, unknown>, success?: string) => Promise<boolean>;

const NAME = "attribute.name.";
const VALUE = "attribute.value.";

/** The characteristics of a product, one per line. The main language says which ones there are. */
function AttributeFields(props: { own: Attributes; main: Attributes; isMain: boolean }) {
  const { own, main, isMain } = props;
  const { t } = useText();
  const [rows, setRows] = useState(() =>
    Object.keys({ ...main, ...own }).map((name, key) => ({ key, name })),
  );
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-medium">{t("productPage.attributes")}</legend>
      <Text isSmall isSubtle>
        {t(isMain ? "productPage.attributesHint" : "productPage.attributesOther")}
      </Text>
      {rows.map(({ key, name }) => (
        <div key={key} className="flex items-center gap-2">
          <Input
            name={`${NAME}${key}`}
            defaultValue={name}
            readOnly={!isMain}
            maxLength={60}
            aria-label={t("common.name")}
            placeholder={t("common.name")}
          />
          <Input
            name={`${VALUE}${key}`}
            defaultValue={typedAttribute(own[name])}
            maxLength={1000}
            aria-label={t("productPage.valueOf", { name })}
            placeholder={isMain ? t("productPage.value") : typedAttribute(main[name])}
          />
          {isMain && (
            <Button
              variant="transparent"
              aria-label={t("common.removeOne", { name })}
              onClick={() => setRows((all) => all.filter((row) => row.key !== key))}
            >
              <X size={16} aria-hidden />
            </Button>
          )}
        </div>
      ))}
      {isMain && (
        <Button
          className="self-start"
          onClick={() => setRows((all) => [...all, { key: (all.at(-1)?.key ?? -1) + 1, name: "" }])}
        >
          {t("common.add")}
        </Button>
      )}
    </fieldset>
  );
}

/** @param values The form. @param before The characteristics as they are. @returns Those that were typed. */
function readAttributes(values: Readonly<Record<string, string>>, before: Attributes) {
  return Object.fromEntries(
    Object.entries(values).flatMap(([field, name]) => {
      if (!field.startsWith(NAME)) return [];
      const text = values[`${VALUE}${field.slice(NAME.length)}`];
      return text ? [[name, readAttribute(text, before[name])]] : [];
    }),
  );
}

/** What a product says in each language. */
export function ProductTexts(props: {
  product: Product;
  locales: readonly string[];
  isEditor: boolean;
  save: SaveProduct;
}) {
  const { product, locales, isEditor, save } = props;
  const { t, nameOf } = useText();
  const { default_locale } = useStore();
  const main = product.texts[default_locale]?.attributes ?? {};
  return (
    <Panel title={t("productPage.texts")}>
      <DataTable
        rows={locales}
        rowKey={(locale) => locale}
        empty=""
        columns={[
          { label: t("common.language"), cell: (locale) => nameOf("language", locale) },
          {
            label: t("common.name"),
            cell: (locale) => {
              const own = product.texts[locale];
              // A country without words of its own shows those of its language.
              const text = own?.title ? own : product.texts[languageOf(locale)];
              return text?.title ? (
                <>
                  <Text isStrong={text === own} isSubtle={text !== own}>
                    {text.title}
                  </Text>
                  <Text isSubtle className="line-clamp-2 max-w-prose">
                    {text.subtitle ?? text.description}
                  </Text>
                </>
              ) : (
                t("common.missing")
              );
            },
          },
          isEditor && {
            label: t("common.actions"),
            cell: (locale) => {
              const text = product.texts[locale];
              const own = text?.attributes ?? {};
              const isMain = locale === default_locale;
              return (
                <FormDrawer
                  button={t("common.edit")}
                  title={t("productPage.textsIn", { language: nameOf("language", locale) })}
                  description={isMain ? undefined : t("productPage.textsOther")}
                  fields={[
                    {
                      ...{ name: "title", label: t("common.name"), value: text?.title },
                      ...{ required: isMain, maxLength: 200 },
                    },
                    {
                      ...{ name: "subtitle", label: t("productPage.subtitle") },
                      ...{ value: text?.subtitle, required: false, maxLength: 300 },
                    },
                    {
                      ...{ name: "description", label: t("productPage.description") },
                      ...{ type: "textarea", rows: 10, value: text?.description },
                      ...{ required: false, maxLength: 20_000 },
                    },
                  ]}
                  onSubmit={({ title = "", subtitle = "", description = "", ...rest }) => {
                    const attributes = readAttributes(rest, { ...main, ...own });
                    const texts = { [locale]: { title, subtitle, description, attributes } };
                    return save({ texts });
                  }}
                >
                  <AttributeFields own={own} main={main} isMain={isMain} />
                </FormDrawer>
              );
            },
          },
        ]}
      />
    </Panel>
  );
}

import { languageOf } from "@moduler/languages";
import { publicPath } from "@moduler/languages/addresses";
import { useStore } from "../account/session";
import { Facts, type Field, FormDrawer, Panel, Text, type Texts, useText } from "../ui";

/** What search engines and the address of a page show, in one language. */
export interface SearchTexts {
  path: string;
  seo_title: string | null;
  seo_description: string | null;
}

/**
 * List the fields of the addresses and the texts for search engines, in each language.
 *
 * @param t Writes the texts.
 * @param locales The languages.
 * @param known What is known in each one.
 * @param addressOf Writes the address that visitors see.
 * @returns The fields. `readTexts` reads them back.
 */
export function searchFields(
  t: Texts["t"],
  locales: readonly string[],
  known: Readonly<Record<string, SearchTexts>>,
  addressOf: (locale: string, path: string) => string,
): Field[] {
  return locales.flatMap((locale): Field[] => {
    const own = known[locale];
    return [
      {
        ...{ name: `path:${locale}`, required: false, maxLength: 100 },
        label: `${t("pages.path")} (${addressOf(locale, "…")})`,
        value: own?.path,
        hint: t("seo.pathHint"),
      },
      {
        ...{ name: `seo_title:${locale}`, required: false, maxLength: 120 },
        label: t("seo.pageTitle", { locale }),
        value: own?.seo_title,
        hint: t("seo.titleHint"),
      },
      {
        ...{ name: `seo_description:${locale}`, required: false, maxLength: 320 },
        ...{ type: "textarea", rows: 2 },
        label: t("seo.pageDescription", { locale }),
        value: own?.seo_description,
        hint: t("seo.descriptionHint"),
      },
    ];
  });
}

/**
 * Read a form that has a field per language, whose names end with it.
 *
 * @param values The form.
 * @param locales The languages.
 * @param names The names of the fields.
 * @returns The texts by language. A field that was emptied is an empty text.
 */
export const readTexts = (
  values: Readonly<Record<string, string>>,
  locales: readonly string[],
  names: readonly string[],
) =>
  Object.fromEntries(
    locales.map((locale) => [
      locale,
      Object.fromEntries(names.map((name) => [name, values[`${name}:${locale}`] ?? ""])),
    ]),
  );

/** The address of a product or a category, and what search engines show, in each language. */
export function SearchPanel(props: {
  kind: "products" | "categories";
  locales: readonly string[];
  texts: Readonly<Record<string, SearchTexts>>;
  isEditor: boolean;
  /** Save the texts of each language; false when they were refused. */
  save: (texts: Record<string, Record<string, string>>) => Promise<boolean>;
}) {
  const { kind, locales, texts, isEditor, save } = props;
  const { t } = useText();
  const { default_locale } = useStore();
  const addressOf = (locale: string, path: string) =>
    publicPath({ defaultLocale: default_locale }, locale, `/${kind}/${path}`);
  return (
    <Panel
      title={t("seo.title")}
      actions={
        isEditor && (
          <FormDrawer
            button={t("common.edit")}
            title={t("seo.title")}
            description={t("seo.intro")}
            fields={searchFields(t, locales, texts, addressOf)}
            onSubmit={(values) =>
              save(readTexts(values, locales, ["path", "seo_title", "seo_description"]))
            }
          />
        )
      }
    >
      <Facts
        facts={locales.map((locale) => {
          // The page of a country is the one of its language, until it has its own words.
          const own = texts[locale] ?? texts[languageOf(locale)];
          return [
            locale,
            <div key={locale}>
              <Text className="break-all">
                {own ? addressOf(locale, own.path) : t("seo.noPath")}
              </Text>
              <Text isStrong>{own?.seo_title || t("seo.none")}</Text>
              <Text isSubtle>{own?.seo_description}</Text>
            </div>,
          ];
        })}
      />
    </Panel>
  );
}

import type { SetupForm } from "../server";
import type { SetupPanelProps } from "./shared";
import { Button, ConfirmButton, DataTable, FormDrawer, Panel, Status, Text, useText } from "../ui";

/** What a language still needs. */
type LanguageState = SetupForm["languages"][number];

/** What is left to write in a language. */
function ToDo({ pages, texts, products }: LanguageState) {
  const { t, words } = useText();
  const lines = [
    ...(pages.length > 0 ? [t("setup.missingPages", { names: pages.map(words).join(", ") })] : []),
    ...(texts.length > 0 ? [t("setup.missingTexts", { count: texts.length })] : []),
    ...(products > 0 ? [t("setup.missingProducts", { count: products })] : []),
  ];
  if (lines.length === 0) return <Text>{t("setup.nothing")}</Text>;
  return lines.map((line) => <Text key={line}>{line}</Text>);
}

/** The languages of the store: those that visitors read, and those that are being written. */
export function LanguagesPanel(
  props: SetupPanelProps & { languages: LanguageState[]; supportedLanguages: string[] },
) {
  const { languages, supportedLanguages, setup, isRunning, save } = props;
  const { locales, preparing, defaultLocale } = setup;
  const { t, nameOf } = useText();
  const titleOf = (locale: string) => `${nameOf("language", locale)} (${locale})`;
  const without = (list: string[], locale: string) => list.filter((one) => one !== locale);
  const used = new Set([defaultLocale, ...setup.regions.map((region) => region.defaultLocale)]);
  const button = (label: string, action: () => unknown) => (
    <Button disabled={isRunning} onClick={action}>
      {label}
    </Button>
  );
  return (
    <Panel
      title={t("setup.languages")}
      actions={
        <FormDrawer
          button={t("setup.addLanguage")}
          title={t("setup.addLanguage")}
          description={t("setup.addLanguageText")}
          fields={[
            {
              name: "language",
              label: t("common.language"),
              type: "select",
              options: supportedLanguages,
              optionLabel: (code) => nameOf("language", code),
            },
            { name: "country", label: t("setup.country"), required: false },
          ]}
          onSubmit={({ language, country }) => {
            const locale = country ? `${language}-${country.toUpperCase()}` : language!;
            return save({ preparing: [...preparing, locale] });
          }}
        />
      }
    >
      <DataTable
        rows={languages}
        empty=""
        rowKey={({ locale }) => locale}
        columns={[
          {
            label: t("common.language"),
            cell: ({ locale }) =>
              locale === defaultLocale
                ? `${titleOf(locale)} · ${t("setup.main")}`
                : titleOf(locale),
          },
          {
            label: t("common.status"),
            cell: ({ isLive }) => <Status code={isLive ? "LIVE" : "PREPARING"} />,
          },
          { label: t("setup.toDo"), cell: (state) => <ToDo {...state} /> },
          {
            label: t("common.actions"),
            cell: ({ locale, isLive }) => (
              <div className="flex flex-wrap gap-2">
                {!isLive &&
                  button(t("setup.goLive"), () =>
                    save({ locales: [...locales, locale], preparing: without(preparing, locale) }),
                  )}
                {!isLive &&
                  button(t("setup.remove"), () => save({ preparing: without(preparing, locale) }))}
                {isLive &&
                  locale !== defaultLocale &&
                  button(t("setup.makeMain"), () => save({ defaultLocale: locale }))}
                {isLive && !used.has(locale) && (
                  <ConfirmButton
                    button={t("setup.hide")}
                    title={t("setup.hideTitle", { name: titleOf(locale) })}
                    description={t("setup.hideText")}
                    disabled={isRunning}
                    onConfirm={() =>
                      save({ locales: without(locales, locale), preparing: [...preparing, locale] })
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

import { Text } from "@medusajs/ui";
import { publicPath } from "@moduler/languages/addresses";
import { api, useAction, useApi } from "../ui/api";
import { type Field, FormDrawer, Panel, Ready } from "../ui/components";
import { useText } from "../ui/text";

interface Answer {
  locales: string[];
  default_locale: string;
  texts: Record<string, { path: string; title: string | null; description: string | null }>;
}

const NAMES = ["path", "title", "description"] as const;

/** The address of a product or a category, and what search engines show, in each language. */
export function SeoPanel(props: { kind: "products" | "categories"; id: string }) {
  const { kind, id } = props;
  const { t } = useText();
  const route = `seo/${kind}/${id}`;
  const seo = useApi<Answer>(route);
  const { run } = useAction(seo.reload);
  const addressOf = ({ default_locale }: Answer, locale: string, path: string) =>
    publicPath({ defaultLocale: default_locale }, locale, `/${kind}/${path}`);
  const save = (values: Record<string, string>) => {
    const texts = Object.fromEntries(
      seo.data!.locales.map((locale) => [
        locale,
        Object.fromEntries(NAMES.map((name) => [name, values[`${name}:${locale}`] ?? ""])),
      ]),
    );
    return run(() => api(route, { method: "POST", body: { texts } }), t("seo.saved"));
  };
  const fields = (answer: Answer): Field[] =>
    answer.locales.flatMap((locale): Field[] => {
      const own = answer.texts[locale];
      return [
        {
          name: `path:${locale}`,
          label: `${t("pages.path")} (${addressOf(answer, locale, "…")})`,
          value: own?.path,
          required: false,
          hint: t("seo.pathHint"),
        },
        {
          name: `title:${locale}`,
          label: t("seo.pageTitle", { locale }),
          value: own?.title,
          required: false,
          hint: t("seo.titleHint"),
        },
        {
          name: `description:${locale}`,
          label: t("seo.pageDescription", { locale }),
          type: "textarea",
          value: own?.description,
          required: false,
          hint: t("seo.descriptionHint"),
        },
      ];
    });
  return (
    <Panel
      title={t("seo.title")}
      actions={
        seo.data && (
          <FormDrawer
            button={t("common.edit")}
            title={t("seo.title")}
            description={t("seo.intro")}
            fields={fields(seo.data)}
            onSubmit={save}
          />
        )
      }
    >
      <Ready of={seo}>
        {(answer) => (
          <dl className="flex flex-col gap-3 px-6 py-4">
            {answer.locales.map((locale) => {
              const own = answer.texts[locale];
              return (
                <div key={locale}>
                  <Text as="span" size="xsmall" className="text-ui-fg-subtle">
                    <dt>{locale}</dt>
                  </Text>
                  <dd>
                    <Text size="small">
                      {own ? addressOf(answer, locale, own.path) : t("seo.noPath")}
                    </Text>
                    <Text size="small" weight="plus">
                      {own?.title ?? t("seo.none")}
                    </Text>
                    <Text size="small" className="text-ui-fg-subtle">
                      {own?.description}
                    </Text>
                  </dd>
                </div>
              );
            })}
          </dl>
        )}
      </Ready>
    </Panel>
  );
}

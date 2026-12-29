import { publicPath } from "@moduler/languages/addresses";
import { useSession, useStore } from "../account/session";
import type { Category } from "../server";
import { readTexts, searchFields } from "./search-texts";
import { pathsOf } from "./tree";
import {
  ConfirmButton,
  DataTable,
  type Field,
  FormDrawer,
  Page,
  Panel,
  post,
  PublishSwitch,
  Ready,
  remove,
  useAction,
  useApi,
  useText,
} from "../ui";

const NO_PARENT = "NONE";
const WORDS = ["name", "description", "path", "seo_title", "seo_description"] as const;

/** The categories of the shop, as a tree. */
export function CategoriesPage() {
  const { t } = useText();
  const { mayWrite } = useSession();
  const { default_locale } = useStore();
  const loaded = useApi<{ categories: Category[]; locales: string[] }>("categories");
  const { isRunning, run } = useAction(loaded.reload);
  const isEditor = mayWrite("categories");
  const tree = pathsOf(loaded.data?.categories ?? []);
  const locales = loaded.data?.locales ?? [];
  const addressOf = (locale: string, path: string) =>
    publicPath({ defaultLocale: default_locale }, locale, `/categories/${path}`);
  const pathOf = (id: string) => tree.find((one) => one.id === id)?.path ?? t("categories.top");
  const fields = (category?: Category): Field[] => {
    // A category cannot be inside itself, nor inside one that it holds.
    const own = category && pathOf(category.id);
    const parents = tree.filter(({ path }) => path !== own && !path.startsWith(`${own} / `));
    return [
      ...locales.flatMap((locale): Field[] => [
        {
          ...{ name: `name:${locale}`, label: t("categories.name", { locale }), maxLength: 200 },
          ...{ required: locale === default_locale, value: category?.texts[locale]?.name },
        },
        {
          ...{ name: `description:${locale}`, type: "textarea", rows: 3, required: false },
          label: t("categories.description", { locale }),
          value: category?.texts[locale]?.description,
        },
      ]),
      {
        ...{ name: "parent_id", label: t("categories.parent"), type: "select" },
        options: [NO_PARENT, ...parents.map(({ id }) => id)],
        optionLabel: pathOf,
        value: category?.parent_id ?? NO_PARENT,
      },
      {
        ...{ name: "position", label: t("categories.position"), type: "number", min: 0, step: 1 },
        ...{ value: category?.position ?? 0, hint: t("categories.positionHint") },
      },
      ...(category ? searchFields(t, locales, category.texts, addressOf) : []),
    ];
  };
  /** @param values The form. @param names The texts that it has. @returns What the server takes. */
  const bodyOf = (values: Record<string, string>, names: readonly string[]) => ({
    parent_id: values.parent_id === NO_PARENT ? null : values.parent_id,
    position: Number(values.position),
    texts: readTexts(values, locales, names),
  });
  return (
    <Page
      title={t("menu.categories")}
      actions={
        isEditor &&
        loaded.data && (
          <FormDrawer
            isPrimary
            button={t("categories.create")}
            title={t("categories.create")}
            fields={fields()}
            onSubmit={(values) =>
              run(
                () =>
                  post("categories", { ...bodyOf(values, WORDS.slice(0, 2)), is_published: true }),
                t("categories.created"),
              )
            }
          />
        )
      }
    >
      <Panel>
        <Ready of={loaded}>
          {() => (
            <DataTable
              rows={tree}
              empty={t("categories.none")}
              columns={[
                {
                  label: t("common.name"),
                  cell: ({ name, depth }) => (
                    <span style={{ paddingInlineStart: `${depth * 1.25}rem` }}>{name}</span>
                  ),
                },
                {
                  label: t("common.status"),
                  cell: ({ id, name, is_published }) => (
                    <PublishSwitch
                      label={name}
                      isOn={is_published}
                      disabled={isRunning || !isEditor}
                      onChange={(isOn) =>
                        void run(
                          () => post(`categories/${id}`, { is_published: isOn }),
                          t(isOn ? "publish.on" : "publish.off"),
                        )
                      }
                    />
                  ),
                },
                {
                  label: t("menu.products"),
                  isNumber: true,
                  cell: ({ products }) => products,
                },
                isEditor && {
                  label: t("common.actions"),
                  cell: (category) => (
                    <div className="flex flex-wrap gap-2">
                      <FormDrawer
                        button={t("common.edit")}
                        title={category.name}
                        fields={fields(category)}
                        onSubmit={(values) =>
                          run(
                            () => post(`categories/${category.id}`, bodyOf(values, WORDS)),
                            t("categories.saved"),
                          )
                        }
                      />
                      <ConfirmButton
                        button={t("common.delete")}
                        title={t("categories.delete", { name: category.name })}
                        description={t("categories.deleteText")}
                        disabled={isRunning}
                        onConfirm={() =>
                          run(() => remove(`categories/${category.id}`), t("categories.deleted"))
                        }
                      />
                    </div>
                  ),
                },
              ]}
            />
          )}
        </Ready>
      </Panel>
    </Page>
  );
}

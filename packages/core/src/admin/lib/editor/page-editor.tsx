import { Button, Tabs } from "@medusajs/ui";
import { publicPath } from "@moduler/languages/addresses";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, useAction } from "../ui/api";
import { ConfirmButton, Panel, useLeaveWarning } from "../ui/components";
import { useText } from "../ui/text";
import type { MediaItem } from "./media";
import { NO_ROLE, type PageSettings, PageSettingsFields } from "./page-settings-fields";
import { type PageText, PageTextFields } from "./page-text-fields";

interface SavedPage {
  id: string;
  type: string;
  status: string;
  role: string | null;
  tags: string[];
  hero_media_id: string | null;
  updated_at: string;
  texts: ({ locale: string } & { [Name in keyof PageText]: string | null })[];
}

/** What the editor opens. */
export interface EditorData {
  /** Undefined for a new page. */
  page?: SavedPage;
  media?: Record<string, { url: string }>;
  locales: string[];
  default_locale: string;
  roles: string[];
  store_url?: string;
}

const EMPTY: PageText = {
  title: "",
  path: "",
  description: "",
  content: "",
  seo_title: "",
  seo_description: "",
};

/** @param page A saved page. @returns Its texts by language, as the form holds them. */
function textsOf(page: SavedPage | undefined): Record<string, PageText> {
  return Object.fromEntries(
    (page?.texts ?? []).map((row) => [
      row.locale,
      {
        title: row.title ?? "",
        path: row.path ?? "",
        description: row.description ?? "",
        content: row.content ?? "",
        seo_title: row.seo_title ?? "",
        seo_description: row.seo_description ?? "",
      },
    ]),
  );
}

/** Writes a page in every language of the store. */
export function PageEditor({ data, onSaved }: { data: EditorData; onSaved: () => void }) {
  const { page, locales, roles, store_url: storeUrl } = data;
  const { t } = useText();
  const navigate = useNavigate();
  const { isRunning, run } = useAction();
  const [hasChanges, setChanged] = useState(false);
  const [locale, setLocale] = useState(page?.texts[0]?.locale ?? locales[0]!);
  const [texts, setTexts] = useState(() => textsOf(page));
  const [values, setValues] = useState<PageSettings>({
    type: page?.type ?? "ARTICLE",
    status: page?.status ?? "DRAFT",
    role: page?.role ?? NO_ROLE,
    tags: page?.tags.join(", ") ?? "",
    hero: page?.hero_media_id ?? null,
  });
  const [pictures, setPictures] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(data.media ?? {}).map(([id, { url }]) => [id, url])),
  );
  useLeaveWarning(hasChanges);

  const change = (changes: Partial<PageSettings>) => {
    setValues((current) => ({ ...current, ...changes }));
    setChanged(true);
  };
  const changeText = (changes: Partial<PageText>) => {
    setTexts((current) => ({
      ...current,
      [locale]: { ...(current[locale] ?? EMPTY), ...changes },
    }));
    setChanged(true);
  };
  const removeLanguage = () => {
    setTexts(({ [locale]: _removed, ...others }) => others);
    setChanged(true);
  };
  const addPicture = ({ id, url }: MediaItem) =>
    setPictures((current) => ({ ...current, [id]: url }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body = {
      type: values.type,
      status: values.status,
      role: values.role === NO_ROLE ? null : values.role,
      tags: values.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      hero_media_id: values.hero,
      texts,
      ...(page && { updated_at: page.updated_at }),
    };
    void run(async () => {
      const saved = await api<{ page: { id: string } }>(page ? `pages/${page.id}` : "pages", {
        method: "POST",
        body,
      });
      setChanged(false);
      if (page) onSaved();
      else navigate(`/content/pages/${saved.page.id}`, { replace: true });
    }, t("pages.saved"));
  };

  const saved = page?.texts.find((row) => row.locale === locale);
  const store = { defaultLocale: data.default_locale };
  const addressOf = (type: string, path: string) =>
    publicPath(store, locale, type === "ARTICLE" ? `/article/${path}` : `/${path}`);
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Panel
        title={page?.texts[0]?.title ?? t("pages.new")}
        actions={
          <>
            <Button size="small" variant="transparent" asChild>
              <Link to="/content/pages">{t("pages.back")}</Link>
            </Button>
            {page?.status === "PUBLISHED" && saved && (
              <Button size="small" variant="secondary" asChild>
                <a
                  href={`${storeUrl}${addressOf(page.type, saved.path ?? "")}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("pages.view")}
                </a>
              </Button>
            )}
            {page && (
              <ConfirmButton
                button={t("common.delete")}
                title={t("pages.delete")}
                description={t("pages.deleteText")}
                onConfirm={() =>
                  run(async () => {
                    await api(`pages/${page.id}`, { method: "DELETE" });
                    navigate("/content/pages", { replace: true });
                  }, t("pages.deleted"))
                }
              />
            )}
            <Button size="small" type="submit" isLoading={isRunning}>
              {t("common.save")}
            </Button>
          </>
        }
      >
        <PageSettingsFields
          values={values}
          roles={roles}
          pictures={pictures}
          onChange={change}
          onPicture={addPicture}
        />
        <Tabs value={locale} onValueChange={setLocale} className="px-6 py-4">
          <Tabs.List aria-label={t("pages.languages")}>
            {locales.map((name) => (
              <Tabs.Trigger key={name} value={name}>
                {name}
                {texts[name] && " ✓"}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {/* One language at a time, whose fields are built again for each. */}
          <Tabs.Content value={locale} key={locale} className="pt-4">
            <PageTextFields
              text={texts[locale] ?? EMPTY}
              address={addressOf(values.type, "…")}
              pictures={pictures}
              onChange={changeText}
              onPicture={addPicture}
            />
            {texts[locale] && Object.keys(texts).length > 1 && (
              <Button
                size="small"
                variant="transparent"
                type="button"
                className="mt-4"
                onClick={removeLanguage}
              >
                {t("pages.removeLanguage")}
              </Button>
            )}
          </Tabs.Content>
        </Tabs>
      </Panel>
    </form>
  );
}

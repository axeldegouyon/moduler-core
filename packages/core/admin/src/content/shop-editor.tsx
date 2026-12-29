import { type FormEvent, useState } from "react";
import type { Media, ShopForm } from "../server";
import { MediaPicker } from "./media";
import {
  Button,
  Input,
  Labelled,
  Page,
  Panel,
  post,
  Ready,
  Tabs,
  Text,
  Textarea,
  useAction,
  useApi,
  useLeaveWarning,
  useText,
} from "../ui";

/** From this length, a text gets several lines. */
const LONG = 60;

/** @param name A name such as `home.title`. @returns The part of the shop it is for. */
const groupOf = (name: string) => name.split(".")[0]!;

/** @returns Functions that name the texts, the pictures and their groups for the operator. */
function useNames() {
  const { t, has, words } = useText();
  /** @param key A text of the admin. @param name What it names. @returns It, or the name itself. */
  const named = (key: string, name: string, values?: Record<string, string>) =>
    has(key) ? t(key, values) : words(name.replaceAll(".", " "));
  return {
    group: (name: string) => named(`shopGroup.${name}`, name),
    // `product.benefit2Text` is the text of the second advantage.
    text: (name: string) => {
      const [, n = ""] = /(\d+)/.exec(name) ?? [];
      return named(`shopText.${name.replace(n || "#", "#")}`, name, { n });
    },
  };
}

/** The text of the shop in one language. An empty one shows what the theme says. */
function TextField(props: {
  text: ShopForm["texts"][number];
  locale: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { text, locale, value, onChange } = props;
  const { t } = useText();
  const names = useNames();
  const usual = text.defaults[locale] ?? "";
  const values = text.values.map((name) => `{${name}}`).join(", ");
  const field = {
    maxLength: 2000,
    placeholder: usual,
    value,
    onChange: ({ target }: { target: { value: string } }) => onChange(target.value),
  };
  return (
    <Labelled
      label={names.text(text.name)}
      hint={values ? t("shop.values", { values }) : undefined}
    >
      {(id) =>
        usual.length > LONG ? (
          <Textarea id={id} rows={2} {...field} />
        ) : (
          <Input id={id} {...field} />
        )
      }
    </Labelled>
  );
}

/** Changes the texts and the pictures that the theme shows, in every language of the store. */
export function ShopEditor({ form }: { form: ShopForm }) {
  const { locales, texts, pictures } = form;
  const { t } = useText();
  const names = useNames();
  const { isRunning, run } = useAction();
  const [locale, setLocale] = useState(locales[0]!);
  const [saved, setSaved] = useState(form);
  /** What is not saved yet, by language and by name. */
  const [words, setWords] = useState<Record<string, Record<string, string>>>({});
  const [chosen, setChosen] = useState<Record<string, string | null>>({});
  const [urls, setUrls] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(form.media).map(([id, { url }]) => [id, url])),
  );
  const hasChanges = Object.keys(words).length + Object.keys(chosen).length > 0;
  useLeaveWarning(hasChanges);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const body = { texts: words, pictures: chosen };
      const { shop } = await post<{ shop: ShopForm }>("shop", body);
      setSaved(shop);
      setWords({});
      setChosen({});
    }, t("shop.saved"));
  };
  const choose = (name: string, item: Media | null) => {
    if (item) setUrls((current) => ({ ...current, [item.id]: item.url }));
    setChosen((current) => ({ ...current, [name]: item?.id ?? null }));
  };
  const groups = [...new Set(texts.map(({ name }) => groupOf(name)))];

  return (
    <form onSubmit={submit}>
      <Page
        title={t("menu.shop")}
        intro={t("shop.hint")}
        actions={
          <Button variant="primary" type="submit" isLoading={isRunning}>
            {t("common.save")}
          </Button>
        }
      >
        <Panel title={t("shop.texts")}>
          <Tabs.Root value={locale} onValueChange={setLocale} className="px-6 py-4">
            <Tabs.List aria-label={t("pages.languages")}>
              {locales.map((name) => (
                <Tabs.Trigger key={name} value={name}>
                  {name}
                  {words[name] && " •"}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            {/* One language at a time, whose fields are built again for each. */}
            <Tabs.Content value={locale} key={locale} className="flex flex-col gap-8 pt-4">
              {groups.map((group) => (
                <fieldset key={group} className="grid gap-4 md:grid-cols-2">
                  <legend className="mb-3 text-sm font-medium">{names.group(group)}</legend>
                  {saved.texts
                    .filter(({ name }) => groupOf(name) === group)
                    .map((text) => (
                      <TextField
                        key={text.name}
                        text={text}
                        locale={locale}
                        value={words[locale]?.[text.name] ?? text.own[locale] ?? ""}
                        onChange={(value) =>
                          setWords((current) => ({
                            ...current,
                            [locale]: { ...current[locale], [text.name]: value },
                          }))
                        }
                      />
                    ))}
                </fieldset>
              ))}
            </Tabs.Content>
          </Tabs.Root>
        </Panel>
        {pictures.length > 0 && (
          <Panel title={t("shop.pictures")}>
            <div className="grid gap-6 px-6 py-4 md:grid-cols-2">
              {saved.pictures.map(({ name, media_id }) => {
                const id = name in chosen ? chosen[name] : media_id;
                return (
                  <div key={name} className="flex flex-col items-start gap-2">
                    <Text isStrong>{names.text(name)}</Text>
                    {id ? (
                      <img src={urls[id]} alt="" className="max-h-40 rounded-lg" />
                    ) : (
                      <Text isSubtle>{t("shop.themePicture")}</Text>
                    )}
                    <div className="flex gap-2">
                      <MediaPicker
                        button={t("media.choose")}
                        onChoose={(item) => choose(name, item)}
                      />
                      {id && (
                        <Button variant="transparent" onClick={() => choose(name, null)}>
                          {t("pages.removeHero")}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>
        )}
      </Page>
    </form>
  );
}

/** The texts and the pictures of the shop. */
export function ShopPage() {
  const loaded = useApi<{ shop: ShopForm }>("shop");
  return <Ready of={loaded}>{({ shop }) => <ShopEditor form={shop} />}</Ready>;
}

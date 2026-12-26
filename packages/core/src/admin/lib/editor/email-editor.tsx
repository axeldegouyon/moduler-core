import type { EmailTemplate } from "@modulerjs/config";
import type { AdminTextKey } from "@modulerjs/languages/admin";
import { Button, Input, Tabs, Text, Textarea } from "@medusajs/ui";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, useAction } from "../ui/api";
import { useText } from "../ui/text";
import { ConfirmButton, Labelled, Panel, useLeaveWarning } from "../ui/components";

/** The preview follows the operator once they stop writing for this long. */
const PREVIEW_DELAY_MS = 400;

/** The words of an email. */
interface Words {
  subject: string;
  body: string;
  action: string | null;
}

/** What the editor opens. */
export interface EmailForm {
  template: EmailTemplate;
  hasButton: boolean;
  values: { name: string; isOptional: boolean; isEssential: boolean }[];
  texts: Record<string, Words & { default: Words; updated_at: string | null }>;
}

/** @returns The words of a text alone, as the API takes them. */
const wordsOf = ({ subject, body, action }: Words): Words => ({ subject, body, action });

/** @returns The words of every language, as the form holds them. */
const draftsOf = (form: EmailForm): Record<string, Words> =>
  Object.fromEntries(Object.entries(form.texts).map(([locale, text]) => [locale, wordsOf(text)]));

/** Shows an email as a customer would receive it. */
function Preview(props: { template: string; locale: string; words: Words }) {
  const { template, locale, words } = props;
  const { t } = useText();
  const [shown, setShown] = useState<{ subject: string; html: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { subject, body, action } = words;
  useEffect(() => {
    let isCurrent = true;
    const timer = setTimeout(() => {
      api<{ subject: string; html: string }>(`emails/${template}/preview`, {
        method: "POST",
        body: { locale, subject, body, action },
      })
        .then((email) => {
          if (!isCurrent) return;
          setShown(email);
          setError(null);
        })
        .catch((problem: Error) => isCurrent && setError(problem.message));
    }, PREVIEW_DELAY_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [template, locale, subject, body, action]);
  return (
    <div className="flex flex-col gap-2">
      <Text size="small" weight="plus">
        {t("emails.preview")}
      </Text>
      {error && (
        <Text size="small" role="alert">
          {error}
        </Text>
      )}
      {shown && (
        <>
          <Text size="small">{shown.subject}</Text>
          {/* Without any permission: an email runs no script and opens nothing here. */}
          <iframe
            title={t("emails.preview")}
            sandbox=""
            srcDoc={shown.html}
            className="h-[36rem] w-full rounded-lg border bg-white"
          />
        </>
      )}
      <Text size="xsmall" className="text-ui-fg-subtle">
        {t("emails.previewHint")}
      </Text>
    </div>
  );
}

/** The text of an email, with the values that it can show. */
function BodyField(props: {
  value: string;
  values: EmailForm["values"];
  onChange: (value: string) => void;
}) {
  const { value, values, onChange } = props;
  const { t } = useText();
  const area = useRef<HTMLTextAreaElement>(null);
  const insert = (name: string) => {
    const { selectionStart: start, selectionEnd: end } = area.current!;
    const written = `{${name}}`;
    onChange(`${value.slice(0, start)}${written}${value.slice(end)}`);
    // Once React has written the new text, or the cursor would go to its end.
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(start + written.length, start + written.length);
    });
  };
  return (
    <>
      <Labelled label={t("emails.body")} hint={t("emails.bodyHint")}>
        {(id) => (
          <Textarea
            id={id}
            ref={area}
            required
            rows={12}
            maxLength={10_000}
            value={value}
            onChange={({ target }) => onChange(target.value)}
          />
        )}
      </Labelled>
      <div role="group" aria-label={t("emails.values")} className="flex flex-col gap-2">
        <Text size="small" weight="plus">
          {t("emails.values")}
        </Text>
        <div className="flex flex-wrap gap-2">
          {values.map(({ name, isEssential }) => (
            <Button
              key={name}
              type="button"
              size="small"
              variant="secondary"
              title={`{${name}}`}
              onClick={() => insert(name)}
            >
              {t(`emailValue.${name}` as AdminTextKey)}
              {isEssential && " *"}
            </Button>
          ))}
        </div>
        <Text size="xsmall" className="text-ui-fg-subtle">
          {t("emails.valuesHint")}
        </Text>
      </div>
    </>
  );
}

/** Changes the words of an email in every language of the store. */
export function EmailEditor({ form }: { form: EmailForm }) {
  const { template, hasButton, values } = form;
  const { t } = useText();
  const { isRunning, run } = useAction();
  const [saved, setSaved] = useState(form.texts);
  const [drafts, setDrafts] = useState(() => draftsOf(form));
  const locales = Object.keys(saved);
  const [locale, setLocale] = useState(locales[0]!);
  const draft = drafts[locale]!;
  const path = `emails/${template}`;
  const isChanged = (name: string) =>
    JSON.stringify(drafts[name]) !== JSON.stringify(wordsOf(saved[name]!));
  const changed = locales.filter(isChanged);
  useLeaveWarning(changed.length > 0);

  const change = (changes: Partial<Words>) =>
    setDrafts((current) => ({ ...current, [locale]: { ...current[locale]!, ...changes } }));
  /** Take what the server has for one language, and leave what is being written in the others. */
  const accept = (name: string, email: EmailForm) => {
    setSaved((current) => ({ ...current, [name]: email.texts[name]! }));
    setDrafts((current) => ({ ...current, [name]: wordsOf(email.texts[name]!) }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      for (const name of changed.length > 0 ? changed : [locale]) {
        const body = { locale: name, ...drafts[name], updated_at: saved[name]!.updated_at };
        const { email } = await api<{ email: EmailForm }>(path, { method: "POST", body });
        accept(name, email);
      }
    }, t("emails.saved"));
  };
  const reset = () =>
    run(async () => {
      const body = { locale, updated_at: saved[locale]!.updated_at };
      const { email } = await api<{ email: EmailForm }>(path, { method: "DELETE", body });
      accept(locale, email);
    }, t("emails.resetDone"));
  const sendTest = async () => {
    const body = { locale, ...draft };
    const sent: { to: string } = { to: "" };
    await run(
      async () => Object.assign(sent, await api(`${path}/try`, { method: "POST", body })),
      () => t("emails.tested", { email: sent.to }),
    );
  };

  return (
    <form onSubmit={submit}>
      <Panel
        title={t(`email.${template}`)}
        actions={
          <>
            <Button size="small" variant="transparent" asChild>
              <Link to="/supplier/emails">{t("emails.back")}</Link>
            </Button>
            {saved[locale]!.updated_at && (
              <ConfirmButton
                button={t("emails.reset")}
                title={t("emails.reset")}
                description={t("emails.resetText")}
                onConfirm={reset}
              />
            )}
            <Button
              size="small"
              variant="secondary"
              type="button"
              disabled={isRunning}
              onClick={() => void sendTest()}
            >
              {t("emails.test")}
            </Button>
            <Button size="small" type="submit" isLoading={isRunning}>
              {t("common.save")}
            </Button>
          </>
        }
      >
        <Tabs value={locale} onValueChange={setLocale} className="px-6 py-4">
          <Tabs.List aria-label={t("pages.languages")}>
            {locales.map((name) => (
              <Tabs.Trigger key={name} value={name}>
                {name}
                {isChanged(name) ? " •" : saved[name]!.updated_at && " ✓"}
              </Tabs.Trigger>
            ))}
          </Tabs.List>
          {/* One language at a time, whose fields are built again for each. */}
          <Tabs.Content value={locale} key={locale} className="grid gap-6 pt-4 xl:grid-cols-2">
            <div className="flex flex-col gap-4">
              <Labelled label={t("emails.subject")}>
                {(id) => (
                  <Input
                    id={id}
                    required
                    maxLength={200}
                    value={draft.subject}
                    onChange={({ target }) => change({ subject: target.value })}
                  />
                )}
              </Labelled>
              <BodyField value={draft.body} values={values} onChange={(body) => change({ body })} />
              {hasButton && (
                <Labelled label={t("emails.action")}>
                  {(id) => (
                    <Input
                      id={id}
                      required
                      maxLength={80}
                      value={draft.action ?? ""}
                      onChange={({ target }) => change({ action: target.value })}
                    />
                  )}
                </Labelled>
              )}
            </div>
            <Preview template={template} locale={locale} words={draft} />
          </Tabs.Content>
        </Tabs>
      </Panel>
    </form>
  );
}

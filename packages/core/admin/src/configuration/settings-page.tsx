import type { AdminTextKey } from "@moduler/languages/admin";
import { useId } from "react";
import { useSession, useStore } from "../account/session";
import type { Setting, Suppliers } from "../server";
import {
  Button,
  DataTable,
  FormDrawer,
  Page,
  Panel,
  post,
  readField,
  Ready,
  SchemaFormField,
  SchemaValue,
  Switch,
  Text,
  useAction,
  useApi,
  useQuestion,
  useText,
} from "../ui";

interface Settings {
  settings: Setting[];
  currencies: string[];
}

interface GroupProps {
  name: string;
  settings: Setting[];
  currencies: string[];
  isSaving: boolean;
  /** Save some values; false when they were refused. */
  save: (values: Record<string, unknown>) => Promise<boolean>;
}

const FLAGS = "flags";
/** Its defaults are samples: a store has nothing to go back to. */
const IDENTITY = "identity";
/** The features whose end changes something for people who already use them. */
const WARNINGS: Readonly<Record<string, readonly [AdminTextKey, AdminTextKey]>> = {
  "flags.subscriptions": ["settings.subscriptionsOffTitle", "settings.subscriptionsOff"],
  "flags.affiliates": ["settings.affiliatesOffTitle", "settings.affiliatesOff"],
};

/** What only makes sense while a supplier prepares the orders. */
const OF_SUPPLIERS = /^(handoff\.|shipping\.(price|rateChangeAlertPercent)$)/;

const isSame = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const labelOf = (key: string) => `setting.${key}` as AdminTextKey;

/** One feature, on or off. */
function Feature({ setting, isSaving, save }: { setting: Setting } & Omit<GroupProps, "settings">) {
  const { key, value, locked } = setting;
  const { t } = useText();
  const id = useId();
  const ask = useQuestion();
  const toggle = async (isOn: boolean) => {
    const warning = WARNINGS[key];
    if (!isOn && warning) {
      const [title, description] = warning;
      const confirm = t("settings.turnOff");
      const isSure = await ask({ title: t(title), description: t(description), confirm });
      if (!isSure) return;
    }
    await save({ [key]: isOn });
  };
  return (
    <div className="flex items-center justify-between gap-4 px-6 py-4">
      <div>
        <label htmlFor={id}>{t(labelOf(key))}</label>
        {locked && (
          <Text id={`${id}-locked`} isSubtle>
            {t("settings.needsCards")}
          </Text>
        )}
      </div>
      <Switch
        id={id}
        checked={value === true && !locked}
        disabled={isSaving || locked !== null}
        aria-describedby={locked ? `${id}-locked` : undefined}
        onChange={toggle}
      />
    </div>
  );
}

/** The settings of one topic, and the form that changes them. */
function Group({ name, settings, currencies, isSaving, save }: GroupProps) {
  const { t, dateTime } = useText();
  const title = t(`settingGroup.${name}` as AdminTextKey);
  const submit = async (_values: unknown, form: HTMLFormElement) => {
    const data = new FormData(form);
    const changes = settings.flatMap((setting) => {
      const value = readField(data, setting, currencies);
      return isSame(value, setting.value) ? [] : [[setting.key, value]];
    });
    return changes.length === 0 || save(Object.fromEntries(changes));
  };
  return (
    <Panel
      title={title}
      actions={
        <FormDrawer button={t("common.edit")} title={title} onSubmit={submit}>
          {settings.map((setting) => (
            <SchemaFormField
              key={setting.key}
              field={setting}
              label={t(labelOf(setting.key))}
              value={setting.value}
              currencies={currencies}
              optionLabel={setting.titles && ((option) => setting.titles![option]!)}
            />
          ))}
        </FormDrawer>
      }
    >
      <DataTable
        rows={settings}
        empty=""
        rowKey={({ key }) => key}
        columns={[
          { label: t("settings.setting"), cell: ({ key }) => t(labelOf(key)) },
          {
            label: t("settings.value"),
            cell: (setting) => (
              <SchemaValue field={setting} value={setting.value} titles={setting.titles} />
            ),
          },
          { label: t("common.updated"), cell: ({ updated_at }) => dateTime(updated_at) },
          {
            label: t("common.actions"),
            cell: ({ key, value, default: initial }) =>
              name !== IDENTITY &&
              !isSame(value, initial) && (
                <Button
                  disabled={isSaving}
                  aria-label={t("settings.resetLabel", { setting: t(labelOf(key)) })}
                  onClick={() => save({ [key]: null })}
                >
                  {t("settings.reset")}
                </Button>
              ),
          },
        ]}
      />
    </Panel>
  );
}

/** What the operators choose about their store, by topic. */
export function SettingsPage() {
  const { t } = useText();
  const { mayRead } = useSession();
  const { reload } = useStore();
  const loaded = useApi<Settings>("settings");
  const suppliers = useApi<Pick<Suppliers, "is_external">>(
    mayRead("suppliers") ? "suppliers" : null,
  );
  const { isRunning, run } = useAction(() => {
    loaded.reload();
    // The menu and the pages follow what is on.
    reload();
  });
  const save = (values: Record<string, unknown>) =>
    run(() => post("settings", { values }), t("settings.saved"));
  return (
    <Page title={t("menu.settings")} intro={t("settings.intro")}>
      <Ready of={loaded}>
        {({ settings: all, currencies }) => {
          const isExternal = suppliers.data?.is_external ?? true;
          const settings = all.filter(({ key }) => isExternal || !OF_SUPPLIERS.test(key));
          const names = [...new Set(settings.map(({ key }) => key.split(".")[0]!))];
          return names.map((name) => {
            const shared = { name, currencies, isSaving: isRunning, save };
            const group = settings.filter(({ key }) => key.startsWith(`${name}.`));
            if (name !== FLAGS) return <Group key={name} settings={group} {...shared} />;
            return (
              <Panel key={name} title={t("settingGroup.flags")}>
                {group.map((setting) => (
                  <Feature key={setting.key} setting={setting} {...shared} />
                ))}
              </Panel>
            );
          });
        }}
      </Ready>
    </Page>
  );
}

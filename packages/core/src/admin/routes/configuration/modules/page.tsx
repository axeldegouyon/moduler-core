import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Button, Text } from "@medusajs/ui";
import type { ModuleFamily, SchemaField } from "@modulerjs/config";
import type { AdminTextKey } from "@modulerjs/languages/admin";
import { PackagesPanel } from "../../../lib/setup/packages-panel";
import { type AccountKey, AccountFields, readAccount } from "../../../lib/ui/account-fields";
import { api, useAction, useApi } from "../../../lib/ui/api";
import {
  ConfirmButton,
  DataTable,
  FormDrawer,
  Panel,
  Ready,
  Status,
} from "../../../lib/ui/components";
import { CheckField } from "../../../lib/ui/schema-fields";
import { useText } from "../../../lib/ui/text";

interface StoreModule {
  family: ModuleFamily;
  name: string;
  title: string;
  isSandbox: boolean;
  is_active: boolean;
  fields: SchemaField[];
  values: Record<string, unknown>;
  secrets: AccountKey[];
  problems: string[];
  webhooks: { use: "payments" | "payouts" | "supplier"; url: string }[];
  canPrepare: boolean;
}

interface RowProps {
  module: StoreModule;
  isRunning: boolean;
  save: (module: StoreModule, body: object) => Promise<boolean>;
  prepare: (module: StoreModule) => Promise<unknown>;
}

const IS_ACTIVE = "is_active";
/** The choice of no module, which every family has but the payments. */
const NONE = "none";
/** The families that use one module at a time. */
const SINGLE: readonly ModuleFamily[] = ["email", "marketing", "cdn"];

/** @param module A module. @returns Whether there is nothing to ask before it is turned on. */
const needsNothing = ({ fields, secrets }: StoreModule) => fields.length + secrets.length === 0;

/** The addresses that the service of a module calls. */
function Webhooks({ webhooks }: Pick<StoreModule, "webhooks">) {
  const { t } = useText();
  if (webhooks.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <Text size="small" weight="plus">
        {t("modules.webhooks")}
      </Text>
      {webhooks.map(({ use, url }) => (
        <Text key={use} size="xsmall" className="break-all">
          {t(`modules.webhook.${use}`)}: <code>{url}</code>
        </Text>
      ))}
    </div>
  );
}

/** What an operator can do with a module. */
function Actions({ module, isRunning, save, prepare }: RowProps) {
  const { t } = useText();
  const { title, is_active: isActive, fields, secrets, values, webhooks } = module;
  if (module.name === NONE) {
    return isActive ? null : (
      <ConfirmButton
        button={t("modules.useNone")}
        title={t("modules.useNoneTitle")}
        description={t("modules.turnOffText")}
        disabled={isRunning}
        onConfirm={() => save(module, { is_active: true })}
      />
    );
  }
  const submit = async (_values: unknown, form: HTMLFormElement) => {
    const data = new FormData(form);
    return save(module, { is_active: data.has(IS_ACTIVE), ...readAccount(data, module) });
  };
  return (
    <div className="flex flex-wrap gap-2">
      {!needsNothing(module) && (
        <FormDrawer
          button={isActive ? t("common.edit") : t("modules.setUp")}
          title={title}
          onSubmit={submit}
        >
          <Webhooks webhooks={webhooks} />
          <AccountFields fields={fields} values={values} secrets={secrets} />
          <CheckField name={IS_ACTIVE} label={t("modules.use")} isChecked />
        </FormDrawer>
      )}
      {!isActive && needsNothing(module) && (
        <Button
          size="small"
          variant="secondary"
          disabled={isRunning}
          onClick={() => save(module, { is_active: true })}
        >
          {t("modules.turnOn")}
        </Button>
      )}
      {isActive && (
        <ConfirmButton
          button={t("settings.turnOff")}
          title={t("modules.turnOffTitle", { name: title })}
          description={t("modules.turnOffText")}
          disabled={isRunning}
          onConfirm={() => save(module, { is_active: false, settings: values })}
        />
      )}
      {module.canPrepare && (
        <Button
          size="small"
          variant="secondary"
          disabled={isRunning}
          onClick={() => prepare(module)}
        >
          {t("modules.prepare")}
        </Button>
      )}
    </div>
  );
}

/** The services that the store works with: on or off, and their accounts. */
export default function ModulesPage() {
  const { t } = useText();
  const loaded = useApi<{ modules: StoreModule[] }>("modules");
  const { isRunning, run } = useAction(loaded.reload);
  const save = ({ family, name }: StoreModule, body: object) =>
    run(() => api(`modules/${family}/${name}`, { method: "POST", body }), t("modules.saved"));
  const prepare = ({ family, name }: StoreModule) => {
    let report = { created: [] as string[], toStart: [] as string[] };
    const list = (names: string[]) => names.join(", ") || "–";
    return run(
      async () => {
        report = await api(`modules/${family}/${name}/prepare`, { method: "POST" });
      },
      () => t("modules.prepared", { created: list(report.created), toStart: list(report.toStart) }),
    );
  };
  const noteOf = ({ family, name, isSandbox, problems }: StoreModule) => {
    if (name === NONE) return t("modules.noneText");
    if (problems.length > 0) return problems.join("; ");
    if (isSandbox) return t("modules.sandbox");
    return family === "supplier" ? t("modules.supplier") : "";
  };
  return (
    <div className="flex flex-col gap-3">
      <Text className="text-ui-fg-subtle">{t("modules.intro")}</Text>
      <Ready of={loaded}>
        {({ modules }) => {
          const families = [...new Set(modules.map(({ family }) => family))];
          return families.map((family) => (
            <Panel
              key={family}
              title={t(`moduleFamily.${family}` as AdminTextKey)}
              actions={
                SINGLE.includes(family) && (
                  <Text size="small" className="text-ui-fg-subtle">
                    {t("modules.one")}
                  </Text>
                )
              }
            >
              <DataTable
                rows={modules.filter((module) => module.family === family)}
                empty={t("modules.empty")}
                rowKey={({ name }) => name}
                columns={[
                  {
                    label: t("modules.module"),
                    cell: (module) => (
                      <>
                        <Text size="small">
                          {module.name === NONE ? t("modules.none") : module.title}
                        </Text>
                        <Text size="xsmall" className="text-ui-fg-subtle">
                          {noteOf(module)}
                        </Text>
                      </>
                    ),
                  },
                  {
                    label: t("common.status"),
                    cell: ({ is_active, problems }) => {
                      const code = problems.length > 0 ? "INCOMPLETE" : "ACTIVE";
                      return <Status code={is_active ? code : "OFF"} />;
                    },
                  },
                  {
                    label: t("common.actions"),
                    cell: (module) => <Actions {...{ module, isRunning, save, prepare }} />,
                  },
                ]}
              />
            </Panel>
          ));
        }}
      </Ready>
      <PackagesPanel onChange={loaded.reload} />
    </div>
  );
}

export const config = defineRouteConfig({
  label: "menu.modules",
  translationNs: "moduler",
  rank: 4,
});

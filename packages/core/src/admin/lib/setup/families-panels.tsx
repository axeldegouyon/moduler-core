import { Button, Text } from "@medusajs/ui";
import type { ModuleFamily } from "@moduler/config";
import type { AdminTextKey } from "@moduler/languages/admin";
import { AccountFields, readAccount } from "../ui/account-fields";
import { api, useAction } from "../ui/api";
import { DataTable, FormDrawer, Panel, Status } from "../ui/components";
import { CheckField } from "../ui/schema-fields";
import { useText } from "../ui/text";
import {
  changeOf,
  isOnAfter,
  NONE,
  SINGLE,
  type StoreChanges,
  type StoreModule,
  withModule,
  withoutModule,
} from "./changes";

interface FamiliesProps {
  modules: StoreModule[];
  changes: StoreChanges;
  isRunning: boolean;
  /** Replace what waits. */
  update: (changes: StoreChanges) => void;
}

const IS_ACTIVE = "is_active";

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

/** What an operator can do with a module. Nothing changes before the button "Apply". */
function Actions({
  module,
  modules,
  changes,
  isRunning,
  update,
}: FamiliesProps & { module: StoreModule }) {
  const { t } = useText();
  const { isRunning: isPreparing, run } = useAction();
  const { family, name, fields, secrets } = module;
  const change = changeOf(changes, module);
  const isOn = isOnAfter(changes, module, modules);
  const settings = change?.settings ?? module.values;
  const choose = (isActive: boolean) =>
    update(withModule(changes, { module, is_active: isActive, settings, secrets: {} }));
  const button = (text: AdminTextKey, onClick: () => void, isDisabled = isRunning) => (
    <Button size="small" variant="secondary" disabled={isDisabled} onClick={onClick}>
      {t(text)}
    </Button>
  );
  const undo = change && button("changes.undo", () => update(withoutModule(changes, module)));
  if (name === NONE) {
    return undo ?? (isOn ? null : button("modules.useNone", () => choose(true)));
  }
  const submit = async (_values: unknown, form: HTMLFormElement) => {
    const data = new FormData(form);
    const account = readAccount(data, module);
    update(withModule(changes, { module, is_active: data.has(IS_ACTIVE), ...account }));
    return true;
  };
  const prepare = () => {
    let report = { created: [] as string[], toStart: [] as string[] };
    const list = (names: string[]) => names.join(", ") || "–";
    return run(
      async () => {
        report = await api(`modules/${family}/${name}/prepare`, { method: "POST" });
      },
      () => t("modules.prepared", { created: list(report.created), toStart: list(report.toStart) }),
    );
  };
  // A key that waits is as good as one that the store has.
  const keys = secrets.map((key) => {
    const waiting = change?.secrets[key.name];
    return waiting === undefined ? key : { ...key, is_set: waiting !== "" };
  });
  return (
    <div className="flex flex-wrap gap-2">
      {!needsNothing(module) && (
        <FormDrawer
          button={module.is_active ? t("common.edit") : t("modules.setUp")}
          title={module.title}
          submit={t("changes.add")}
          disabled={isRunning}
          onSubmit={submit}
        >
          <Webhooks webhooks={module.webhooks} />
          <AccountFields fields={fields} values={settings} secrets={keys} />
          <CheckField
            name={IS_ACTIVE}
            label={t("modules.use")}
            isChecked={change?.is_active ?? true}
          />
        </FormDrawer>
      )}
      {undo ??
        (isOn
          ? button("settings.turnOff", () => choose(false))
          : needsNothing(module) && button("modules.turnOn", () => choose(true)))}
      {module.canPrepare && button("modules.prepare", () => void prepare(), isPreparing)}
    </div>
  );
}

/** The modules of the store, by what they do, with the ones that it uses. */
export function FamiliesPanels(props: FamiliesProps) {
  const { modules, changes } = props;
  const { t } = useText();
  const noteOf = ({ family, name, isSandbox, problems }: StoreModule) => {
    if (name === NONE) return t("modules.noneText");
    if (problems.length > 0) return problems.join("; ");
    if (isSandbox) return t("modules.sandbox");
    return family === "supplier" ? t("modules.supplier") : "";
  };
  const statusOf = (module: StoreModule) => {
    const isOn = isOnAfter(changes, module, modules);
    if (changeOf(changes, module) || isOn !== module.is_active) return "TO_APPLY";
    if (!isOn) return "OFF";
    return module.problems.length > 0 ? "INCOMPLETE" : "ACTIVE";
  };
  const panel = (family: ModuleFamily) => (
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
                <Text size="small">{module.name === NONE ? t("modules.none") : module.title}</Text>
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {noteOf(module)}
                </Text>
              </>
            ),
          },
          { label: t("common.status"), cell: (module) => <Status code={statusOf(module)} /> },
          { label: t("common.actions"), cell: (module) => <Actions {...props} module={module} /> },
        ]}
      />
    </Panel>
  );
  return <>{[...new Set(modules.map(({ family }) => family))].map(panel)}</>;
}

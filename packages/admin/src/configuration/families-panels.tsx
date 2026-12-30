import type { ModuleFamily } from "@moduler/contracts";
import type { AdminTextKey } from "../i18n";
import type { StoreModule } from "../server";
import {
  changeOf,
  isOnAfter,
  NONE,
  type StoreChanges,
  withModule,
  WITHOUT_PAYMENT,
  withoutModule,
} from "./changes";
import {
  AccountFields,
  Button,
  CheckField,
  DataTable,
  FormDrawer,
  Panel,
  post,
  readAccount,
  Status,
  Text,
  useAction,
  useQuestion,
  useText,
} from "../ui";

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
      <Text isStrong>{t("modules.webhooks")}</Text>
      {webhooks.map(({ use, url }) => (
        <Text key={use} isSmall className="break-all">
          {t(`modules.webhook.${use}`)}: <code>{url}</code>
        </Text>
      ))}
    </div>
  );
}

/** What the operator adds to the DNS for the service to work. */
function Records({ records }: Pick<StoreModule, "records">) {
  const { t } = useText();
  if (records.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <Text isStrong>{t("modules.records")}</Text>
      {records.map(({ type, name, value }) => (
        <Text key={`${type} ${name}`} isSmall className="break-all">
          {type} <code>{name}</code>: <code className="select-all">{value}</code>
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
  const { t, ownText } = useText();
  const ask = useQuestion();
  const { isRunning: isPreparing, run } = useAction();
  const { family, name, folder, fields, secrets } = module;
  const change = changeOf(changes, module);
  const isOn = isOnAfter(changes, module, modules);
  const settings = change?.settings ?? module.values;
  const choose = (isActive: boolean) =>
    update(withModule(changes, { module, is_active: isActive, settings, secrets: {} }));
  /** Some modules say what their end changes for those who already use them. */
  const turnOff = async () => {
    const [title, description] = ["off.title", "off.text"].map((key) =>
      ownText(folder?.split("/").at(-1) ?? null, key),
    );
    const question = title && description && { title, description, confirm: t("settings.turnOff") };
    if (!question || (await ask(question))) choose(false);
  };
  const button = (text: AdminTextKey, onClick: () => void, isDisabled = isRunning) => (
    <Button disabled={isDisabled} onClick={onClick}>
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
        report = await post(`modules/${family}/${name}/prepare`);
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
          <Records records={module.records} />
          <AccountFields folder={module.folder} fields={fields} values={settings} secrets={keys} />
          <CheckField
            name={IS_ACTIVE}
            label={t("modules.use")}
            isChecked={change?.is_active ?? true}
          />
        </FormDrawer>
      )}
      {undo ??
        (isOn
          ? button("settings.turnOff", () => void turnOff())
          : needsNothing(module) && button("modules.turnOn", () => choose(true)))}
      {module.canPrepare && button("modules.prepare", () => void prepare(), isPreparing)}
    </div>
  );
}

/** The modules of the store, by what they do, with the ones that it uses. */
export function FamiliesPanels(props: FamiliesProps) {
  const { modules, changes } = props;
  const { t } = useText();
  const noteOf = ({
    family,
    name,
    isSandbox,
    problems,
    needs,
    planned_charges: count,
  }: StoreModule) => {
    if (name === NONE) return t("modules.noneText");
    if (problems.length > 0) return problems.join("; ");
    if (needs.length > 0) return t("modules.needsCards");
    if (count > 0) return t("modules.charges", { count });
    if (isSandbox) return t("modules.sandbox");
    if (family === "payment" && name === WITHOUT_PAYMENT) return t("modules.withoutPayment");
    return family === "supplier" ? t("modules.supplier") : "";
  };
  const statusOf = (module: StoreModule) => {
    const isOn = isOnAfter(changes, module, modules);
    if (changeOf(changes, module) || isOn !== module.is_active) return "TO_APPLY";
    if (!isOn) return "OFF";
    return module.problems.length > 0 ? "INCOMPLETE" : "ACTIVE";
  };
  const rowsOf = (family: ModuleFamily) => modules.filter((module) => module.family === family);
  const panel = (family: ModuleFamily) => (
    <Panel
      key={family}
      title={t(`moduleFamily.${family}` as AdminTextKey)}
      actions={
        rowsOf(family).some(({ isSingle }) => isSingle) && <Text isSubtle>{t("modules.one")}</Text>
      }
    >
      <DataTable
        rows={rowsOf(family)}
        empty={t("modules.empty")}
        rowKey={({ name }) => name}
        columns={[
          {
            label: t("modules.module"),
            cell: (module) => (
              <>
                <Text>{module.name === NONE ? t("modules.none") : module.title}</Text>
                <Text isSmall isSubtle>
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

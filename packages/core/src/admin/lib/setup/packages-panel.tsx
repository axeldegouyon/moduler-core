import { Button, Input, Label, Switch, Text, toast } from "@medusajs/ui";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api, useAction } from "../ui/api";
import { DataTable, FormDrawer, Panel, Status } from "../ui/components";
import { FileButton } from "../ui/files";
import { CheckField } from "../ui/schema-fields";
import { useText } from "../ui/text";
import { type PackageChange, type StoreChanges, withoutPackage, withPackage } from "./changes";

interface StorePackage {
  name: string;
  folder: string;
  description: string;
  version: string | null;
  latest: string | null;
  /** A later version, which waits for an update of the store. */
  next: string | null;
  state: "installed" | "archive" | "own" | "available";
  canUpdate: boolean;
}

/** What the server says of the themes and the modules. */
export interface PackagesState {
  isAvailable: boolean;
  isWaiting: boolean;
  checkedAt: string | null;
  isAutomatic: boolean;
  job: {
    names: string[];
    status: "running" | "done" | "failed";
    lines: string[];
  } | null;
  packages: StorePackage[];
}

interface PackagesProps {
  state: PackagesState;
  changes: StoreChanges;
  /** The folders of what the store works with once the changes are applied. */
  used: ReadonlySet<string>;
  isRunning: boolean;
  /** Replace what waits. */
  update: (changes: StoreChanges) => void;
  /** Read again what the server says. */
  reload: () => void;
}

const WITH_DATA = "withData";
const EVERY_MS = 5000;
const MAX_ARCHIVE_BYTES = 10_000_000;

/** What the server does, or did last. */
function Progress({ job, isWaiting }: Pick<PackagesState, "job" | "isWaiting">) {
  const { t } = useText();
  if (isWaiting)
    return (
      <Text size="small" className="px-6 py-4" role="status">
        {t("packages.waiting")}
      </Text>
    );
  if (!job) return null;
  return (
    <div className="flex flex-col gap-1 px-6 py-4" role="status">
      <Text size="small" weight="plus">
        {t(`packages.${job.status}`, { name: job.names.map(shortName).join(", ") })}
      </Text>
      {job.lines.slice(-6).map((line, index) => (
        <Text key={index} size="xsmall" className="break-words text-ui-fg-subtle">
          {line}
        </Text>
      ))}
    </div>
  );
}

/** @param name A package. @returns The name that the commands and the guides use. */
export const shortName = (name: string) => name.replace("@moduler/", "");

/** What a theme or a module is for. */
function About({ name, description }: StorePackage) {
  return (
    <>
      <Text size="small">{shortName(name)}</Text>
      <Text size="xsmall" className="text-ui-fg-subtle">
        {description}
      </Text>
    </>
  );
}

/** @returns What waits for a theme or a module. */
const changeOf = ({ packages }: StoreChanges, { name }: StorePackage) =>
  packages.find((change) => change.name === name);

/** @returns Whether the server works on something: it takes one change at a time. */
export const isBusy = (state: PackagesState | null): boolean =>
  Boolean(state?.isWaiting) || state?.job?.status === "running";

/** Forgets what waits for a theme or a module. */
function UndoButton({ name, changes, isRunning, update }: PackagesProps & { name: string }) {
  const { t } = useText();
  return (
    <Button
      size="small"
      variant="secondary"
      disabled={isRunning}
      onClick={() => update(withoutPackage(changes, name))}
    >
      {t("changes.undo")}
    </Button>
  );
}

/** The themes and the modules of the store, to update or to remove. */
function InstalledList(props: PackagesProps) {
  const { state, changes, used, isRunning, update } = props;
  const { t } = useText();
  const add = (change: PackageChange) => update(withPackage(changes, change));
  const actions = (one: StorePackage) => {
    const { name, folder, state: origin, canUpdate } = one;
    if (changeOf(changes, one)) return <UndoButton {...props} name={name} />;
    const canRemove = (origin === "installed" || origin === "archive") && !used.has(folder);
    return (
      <div className="flex flex-wrap gap-2">
        {canUpdate && (
          <Button
            size="small"
            variant="secondary"
            disabled={isRunning}
            onClick={() => add({ action: "update", name, folder })}
          >
            {t("packages.update")}
          </Button>
        )}
        {canRemove && (
          <FormDrawer
            button={t("packages.remove")}
            title={t("packages.removeTitle", { name: shortName(name) })}
            description={t("packages.removeText")}
            submit={t("changes.add")}
            disabled={isRunning}
            onSubmit={async (_values, form) => {
              const withData = new FormData(form).has(WITH_DATA);
              add({ action: "remove", name, folder, ...(withData && { withData }) });
              return true;
            }}
          >
            <CheckField name={WITH_DATA} label={t("packages.withData")} isChecked={false} />
            <Text size="xsmall" className="text-ui-fg-subtle">
              {t("packages.withDataHint")}
            </Text>
          </FormDrawer>
        )}
      </div>
    );
  };
  return (
    <DataTable
      rows={state.packages.filter((one) => one.state !== "available")}
      empty={t("packages.empty")}
      rowKey={({ folder }) => folder}
      columns={[
        { label: t("common.name"), cell: About },
        {
          label: t("packages.version"),
          cell: ({ version, latest, next, canUpdate }) => (
            <>
              <Text size="small">{canUpdate ? `${version} → ${latest}` : version}</Text>
              {next && (
                <Text size="xsmall" className="text-ui-fg-subtle">
                  {t("packages.next", { version: next })}
                </Text>
              )}
            </>
          ),
        },
        {
          label: t("common.status"),
          cell: (one) => {
            if (changeOf(changes, one)) return <Status code="TO_APPLY" />;
            const code = used.has(one.folder) ? "USED" : one.state.toUpperCase();
            return <Status code={`PACKAGE_${code}`} />;
          },
        },
        { label: t("common.actions"), cell: actions },
      ]}
    />
  );
}

/** The themes and the modules that the store could have, with a search. */
function AvailableList(props: PackagesProps) {
  const { state, changes, isRunning, update } = props;
  const { t } = useText();
  const [text, setText] = useState("");
  const words = text.toLowerCase().split(/\s+/);
  const rows = state.packages.filter((one) => {
    const about = `${one.name} ${one.description}`.toLowerCase();
    return one.state === "available" && words.every((word) => about.includes(word));
  });
  return (
    <>
      <div className="px-6 py-4">
        <Input
          type="search"
          aria-label={t("common.search")}
          placeholder={t("packages.search")}
          value={text}
          maxLength={100}
          onChange={({ target }) => setText(target.value)}
        />
      </div>
      <DataTable
        rows={rows}
        empty={t(text ? "packages.noResult" : "packages.nothingToAdd")}
        rowKey={({ folder }) => folder}
        columns={[
          { label: t("common.name"), cell: About },
          {
            label: t("packages.version"),
            cell: ({ latest, next }) => latest ?? t("packages.next", { version: next ?? "" }),
          },
          {
            label: t("common.actions"),
            cell: (one) => {
              const { name, folder, latest } = one;
              if (changeOf(changes, one)) return <UndoButton {...props} name={name} />;
              if (!latest) return null;
              return (
                <Button
                  size="small"
                  variant="secondary"
                  disabled={isRunning}
                  onClick={() => update(withPackage(changes, { action: "install", name, folder }))}
                >
                  {t("packages.install")}
                </Button>
              );
            },
          },
        ]}
      />
    </>
  );
}

/**
 * Follow what the server does with the themes and the modules.
 *
 * @param onChange Called once a change is in the store.
 * @returns What it says, null before the first answer, and a function that reads it again.
 */
export function usePackages(onChange: () => void): {
  state: PackagesState | null;
  reload: () => Promise<void>;
} {
  const [state, setState] = useState<PackagesState | null>(null);
  const reload = useCallback(
    // The store starts again during a change: what was read before stays on the screen.
    () => api<PackagesState>("packages").then(setState, () => undefined),
    [],
  );
  useEffect(() => {
    void reload();
    const timer = setInterval(() => void reload(), EVERY_MS);
    return () => clearInterval(timer);
  }, [reload]);
  const status = state?.job?.status;
  const before = useRef(status);
  useEffect(() => {
    if (before.current === "running" && status === "done") onChange();
    before.current = status;
  }, [status, onChange]);
  return { state, reload };
}

/** The versions of the themes and the modules: updates, removals and additions. */
export function PackagesPanel(props: PackagesProps) {
  const { state, changes, isRunning, update, reload } = props;
  const { t, dateTime } = useText();
  const switchId = useId();
  const { isRunning: isAsking, run } = useAction(reload);
  if (!state.isAvailable) {
    return (
      <Panel title={t("packages.title")}>
        <Text size="small" className="px-6 py-4 text-ui-fg-subtle">
          {t("packages.away")}
        </Text>
      </Panel>
    );
  }
  const { isWaiting, isAutomatic, checkedAt, job, packages } = state;
  const isWorking = isAsking || isBusy(state);
  // These two change nothing in the store: they do not wait for the button.
  const ask = (body: object) =>
    run(() => api("packages", { method: "POST", body }), t("packages.asked"));
  const addArchives = async (files: File[]) => {
    const isSmall = files.every(({ size }) => size <= MAX_ARCHIVE_BYTES);
    if (isSmall) update({ ...changes, archives: [...changes.archives, ...files] });
    else toast.error(t("packages.tooLarge"));
  };
  const updates = packages.filter((one) => one.canUpdate && !changeOf(changes, one));
  const updateAll = () => {
    const all = updates.map(({ name, folder }) => ({ action: "update", name, folder }) as const);
    update(all.reduce(withPackage, changes));
  };
  return (
    <>
      <Panel
        title={t("packages.title")}
        actions={
          <>
            <Text size="xsmall" className="text-ui-fg-subtle">
              {t("packages.checked", { date: dateTime(checkedAt) })}
            </Text>
            <Button
              size="small"
              variant="secondary"
              disabled={isWorking}
              onClick={() => ask({ action: "check" })}
            >
              {t("packages.check")}
            </Button>
            {updates.length > 1 && (
              <Button size="small" variant="secondary" disabled={isRunning} onClick={updateAll}>
                {t("packages.updateAll")}
              </Button>
            )}
          </>
        }
      >
        <div className="flex items-start gap-3 px-6 py-4">
          <Switch
            id={switchId}
            size="small"
            checked={isAutomatic}
            disabled={isWorking}
            aria-describedby={`${switchId}-hint`}
            onCheckedChange={(isOn) => ask({ action: "automatic", isOn })}
          />
          <div>
            <Label htmlFor={switchId} size="small">
              {t("packages.automatic")}
            </Label>
            <Text id={`${switchId}-hint`} size="xsmall" className="text-ui-fg-subtle">
              {t("packages.automaticHint")}
            </Text>
          </div>
        </div>
        <Progress job={job} isWaiting={isWaiting} />
        <InstalledList {...props} />
      </Panel>
      <Panel
        title={t("packages.addTitle")}
        actions={
          <FileButton
            button={t("packages.archive")}
            accept=".zip,application/zip"
            isMultiple
            disabled={isRunning}
            onFiles={addArchives}
          />
        }
      >
        <Text size="small" className="px-6 py-4 text-ui-fg-subtle">
          {t("packages.archiveHint")}
        </Text>
        <AvailableList {...props} />
      </Panel>
    </>
  );
}

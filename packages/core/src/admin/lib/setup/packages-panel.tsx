import { Button, Input, Label, Switch, Text } from "@medusajs/ui";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api, useAction } from "../ui/api";
import { DataTable, FormDrawer, Panel, Status } from "../ui/components";
import { FileButton, toBase64 } from "../ui/files";
import { CheckField } from "../ui/schema-fields";
import { useText } from "../ui/text";

type PackageAction = "install" | "update" | "remove";

interface StorePackage {
  name: string;
  folder: string;
  description: string;
  version: string | null;
  latest: string | null;
  /** A later version, which waits for an update of the store. */
  next: string | null;
  state: "installed" | "archive" | "own" | "available";
  isUsed: boolean;
  canUpdate: boolean;
}

interface InstallerState {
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

interface ListProps {
  packages: StorePackage[];
  isBusy: boolean;
  change: (action: PackageAction, names: string[], withData?: boolean) => Promise<boolean>;
}

const WITH_DATA = "withData";
const EVERY_MS = 5000;

/** What the installer of the server does, or did last. */
function Progress({ job, isWaiting }: Pick<InstallerState, "job" | "isWaiting">) {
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
const shortName = (name: string) => name.replace("@modulerjs/", "");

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

/** The themes and the modules of the store, to update or to remove. */
function InstalledList({ packages, isBusy, change }: ListProps) {
  const { t } = useText();
  return (
    <DataTable
      rows={packages.filter(({ state }) => state !== "available")}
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
          cell: ({ state, isUsed }) => (
            <Status code={isUsed ? "PACKAGE_USED" : `PACKAGE_${state.toUpperCase()}`} />
          ),
        },
        {
          label: t("common.actions"),
          cell: ({ name, state, isUsed, canUpdate }) => (
            <div className="flex flex-wrap gap-2">
              {canUpdate && (
                <Button
                  size="small"
                  variant="secondary"
                  disabled={isBusy}
                  onClick={() => change("update", [name])}
                >
                  {t("packages.update")}
                </Button>
              )}
              {(state === "installed" || state === "archive") && !isUsed && (
                <FormDrawer
                  button={t("packages.remove")}
                  title={t("packages.removeTitle", { name: shortName(name) })}
                  description={t("packages.removeText")}
                  submit={t("packages.remove")}
                  disabled={isBusy}
                  onSubmit={(_values, form) =>
                    change("remove", [name], new FormData(form).has(WITH_DATA))
                  }
                >
                  <CheckField name={WITH_DATA} label={t("packages.withData")} isChecked={false} />
                  <Text size="xsmall" className="text-ui-fg-subtle">
                    {t("packages.withDataHint")}
                  </Text>
                </FormDrawer>
              )}
            </div>
          ),
        },
      ]}
    />
  );
}

/** The themes and the modules that the store could have, with a search. */
function AvailableList({ packages, isBusy, change }: ListProps) {
  const { t } = useText();
  const [text, setText] = useState("");
  const words = text.toLowerCase().split(/\s+/);
  const rows = packages.filter(({ state, name, description }) => {
    const about = `${name} ${description}`.toLowerCase();
    return state === "available" && words.every((word) => about.includes(word));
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
            cell: ({ name, latest }) =>
              latest && (
                <Button size="small" disabled={isBusy} onClick={() => change("install", [name])}>
                  {t("packages.install")}
                </Button>
              ),
          },
        ]}
      />
    </>
  );
}

/**
 * The versions of the themes and the modules: updates, removals and additions, which the installer
 * of the server does.
 *
 * @param props.onChange Called once a change is in the store.
 */
export function PackagesPanel({ onChange }: { onChange: () => void }) {
  const { t, dateTime } = useText();
  const switchId = useId();
  const [state, setState] = useState<InstallerState | null>(null);
  const load = useCallback(
    // The store starts again during a change: what was read before stays on the screen.
    () => api<InstallerState>("packages").then(setState, () => undefined),
    [],
  );
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);
  const status = state?.job?.status;
  const before = useRef(status);
  useEffect(() => {
    if (before.current === "running" && status === "done") onChange();
    before.current = status;
  }, [status, onChange]);
  const { isRunning, run } = useAction(() => void load());
  if (!state) return null;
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
  const isBusy = isRunning || isWaiting || status === "running";
  const ask = (body: object) =>
    run(() => api("packages", { method: "POST", body }), t("packages.asked"));
  const change: ListProps["change"] = (action, names, withData) =>
    ask({ action, names, ...(withData && { withData }) });
  const upload = ([file]: File[]) =>
    run(
      async () =>
        api("packages/archive", {
          method: "POST",
          body: { name: file!.name.slice(-120), content: await toBase64(file!) },
        }),
      t("packages.asked"),
    );
  const updates = packages.filter(({ canUpdate }) => canUpdate).map(({ name }) => name);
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
              disabled={isBusy}
              onClick={() => ask({ action: "check" })}
            >
              {t("packages.check")}
            </Button>
            {updates.length > 1 && (
              <Button size="small" disabled={isBusy} onClick={() => change("update", updates)}>
                {t("packages.updateAll")}
              </Button>
            )}
          </>
        }
      >
        <div className="flex flex-col gap-3 px-6 py-4">
          <Text size="small" className="text-ui-fg-subtle">
            {t("packages.intro")}
          </Text>
          <div className="flex items-start gap-3">
            <Switch
              id={switchId}
              size="small"
              checked={isAutomatic}
              disabled={isBusy}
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
        </div>
        <Progress job={job} isWaiting={isWaiting} />
        <InstalledList {...{ packages, isBusy, change }} />
      </Panel>
      <Panel
        title={t("packages.addTitle")}
        actions={
          <FileButton
            button={t("packages.archive")}
            accept=".zip,application/zip"
            disabled={isBusy}
            onFiles={upload}
          />
        }
      >
        <Text size="small" className="px-6 py-4 text-ui-fg-subtle">
          {t("packages.archiveHint")}
        </Text>
        <AvailableList {...{ packages, isBusy, change }} />
      </Panel>
    </>
  );
}

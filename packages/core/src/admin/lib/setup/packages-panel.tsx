import { Text } from "@medusajs/ui";
import { useCallback, useEffect, useState } from "react";
import { api, useAction } from "../ui/api";
import { DataTable, FormDrawer, Panel, Status } from "../ui/components";
import { useText } from "../ui/text";

interface StorePackage {
  name: string;
  folder: string;
  description: string;
  version: string | null;
  latest: string | null;
  state: "installed" | "changed" | "missing" | "own" | "available";
}

interface InstallerState {
  isAvailable: boolean;
  isWaiting: boolean;
  job: {
    action: "install" | "update";
    name: string;
    status: "running" | "done" | "failed";
    lines: string[];
  } | null;
  packages: StorePackage[];
}

const EVERY_MS = 5000;

/** What the installer of the server does, or did last. */
function Progress({ job, isWaiting }: Pick<InstallerState, "job" | "isWaiting">) {
  const { t } = useText();
  if (isWaiting)
    return (
      <Text size="small" className="px-6 py-4">
        {t("packages.waiting")}
      </Text>
    );
  if (!job) return null;
  return (
    <div className="flex flex-col gap-1 px-6 py-4" role="status">
      <Text size="small" weight="plus">
        {t(`packages.${job.status}`, { name: job.name })}
      </Text>
      {job.lines.slice(-6).map((line, index) => (
        <Text key={index} size="xsmall" className="break-words text-ui-fg-subtle">
          {line}
        </Text>
      ))}
    </div>
  );
}

/** The versions of the themes and the modules, with a button for the new ones. */
export function PackagesPanel() {
  const { t } = useText();
  const [state, setState] = useState<InstallerState | null>(null);
  const load = useCallback(
    // The store starts again during an installation: what was read before stays on the screen.
    () => api<InstallerState>("packages").then(setState, () => undefined),
    [],
  );
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);
  const { run } = useAction(() => void load());
  if (!state) return null;
  const { isAvailable, isWaiting, job, packages } = state;
  const isBusy = isWaiting || job?.status === "running";
  const ask = (action: "install" | "update", name: string, code = "") =>
    run(
      () => api("packages", { method: "POST", body: { action, name, code } }),
      t("packages.asked"),
    );
  return (
    <Panel title={t("packages.title")}>
      <Text size="small" className="px-6 py-4 text-ui-fg-subtle">
        {t(isAvailable ? "packages.intro" : "packages.away")}
      </Text>
      {isAvailable && (
        <>
          <Progress job={job} isWaiting={isWaiting} />
          <DataTable
            rows={packages}
            empty={t("packages.empty")}
            rowKey={({ folder }) => folder}
            columns={[
              {
                label: t("common.name"),
                cell: ({ folder, description }) => (
                  <>
                    <Text size="small">{folder}</Text>
                    <Text size="xsmall" className="text-ui-fg-subtle">
                      {description}
                    </Text>
                  </>
                ),
              },
              { label: t("packages.version"), cell: ({ version }) => version ?? "–" },
              { label: t("packages.latest"), cell: ({ latest }) => latest ?? "–" },
              {
                label: t("common.status"),
                cell: ({ state: code }) => <Status code={`PACKAGE_${code.toUpperCase()}`} />,
              },
              {
                label: t("common.actions"),
                cell: ({ name, state: code, version, latest }) => {
                  const isNew = code === "available";
                  if (isBusy || (!isNew && (code !== "installed" || !latest || latest === version)))
                    return null;
                  const action = isNew ? "install" : "update";
                  return (
                    <FormDrawer
                      button={t(`packages.${action}`)}
                      title={`${t(`packages.${action}`)}: ${name} ${latest ?? ""}`}
                      description={t("packages.how")}
                      submit={t(`packages.${action}`)}
                      fields={[
                        {
                          name: "code",
                          label: t("packages.code"),
                          hint: t("packages.codeHint"),
                          autoComplete: "one-time-code",
                        },
                      ]}
                      onSubmit={({ code: typed }) => ask(action, name, typed)}
                    />
                  );
                },
              },
            ]}
          />
        </>
      )}
    </Panel>
  );
}

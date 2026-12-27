import { ConfirmButton, DataTable, Panel, Status } from "../ui/components";
import { useText } from "../ui/text";
import type { SetupPanelProps } from "./shared";

export interface Theme {
  name: string;
  title: string;
  version: string | null;
}

/** The themes that are installed, and the one that draws the store. */
export function ThemesPanel({
  themes,
  setup,
  isRunning,
  save,
}: SetupPanelProps & { themes: Theme[] }) {
  const { t } = useText();
  return (
    <Panel title={t("setup.theme")}>
      <DataTable
        rows={themes}
        empty={t("setup.themeNone")}
        rowKey={({ name }) => name}
        columns={[
          { label: t("common.name"), cell: ({ title }) => title },
          { label: t("setup.version"), cell: ({ version }) => version ?? "–" },
          {
            label: t("common.status"),
            cell: ({ name }) => <Status code={name === setup.theme ? "ACTIVE" : "OFF"} />,
          },
          {
            label: t("common.actions"),
            cell: ({ name, title }) =>
              name !== setup.theme && (
                <ConfirmButton
                  button={t("setup.useTheme")}
                  title={t("setup.useThemeTitle", { name: title })}
                  description={t("setup.useThemeText")}
                  disabled={isRunning}
                  onConfirm={() => save({ theme: name })}
                />
              ),
          },
        ]}
      />
    </Panel>
  );
}

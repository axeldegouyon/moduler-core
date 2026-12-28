import { Button } from "@medusajs/ui";
import { DataTable, Panel, Status } from "../ui/components";
import { useText } from "../ui/text";
import type { Theme } from "./changes";

/** The themes that are installed, and the one that the store shows. */
export function ThemesPanel(props: {
  themes: Theme[];
  /** The one that waits to be shown. */
  chosen: Theme | null;
  isRunning: boolean;
  /** Choose a theme; null to keep the one of now. */
  choose: (theme: Theme | null) => void;
}) {
  const { themes, chosen, isRunning, choose } = props;
  const { t } = useText();
  const action = (theme: Theme) => {
    const isWaiting = theme.name === chosen?.name;
    if (theme.isUsed) return null;
    return (
      <Button
        size="small"
        variant="secondary"
        disabled={isRunning}
        onClick={() => choose(isWaiting ? null : theme)}
      >
        {t(isWaiting ? "changes.undo" : "setup.useTheme")}
      </Button>
    );
  };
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
            cell: ({ name, isUsed }) => {
              if (name === chosen?.name) return <Status code="TO_APPLY" />;
              return <Status code={isUsed && !chosen ? "ACTIVE" : "OFF"} />;
            },
          },
          { label: t("common.actions"), cell: action },
        ]}
      />
    </Panel>
  );
}

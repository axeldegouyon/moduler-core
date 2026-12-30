import type { DisputeList } from "../server";
import { DisputeTable } from "./dispute-table";
import { Label, Page, Pager, Panel, Ready, Switch, useApi, useList, useText } from "../ui";

/** The payments that customers contest, first those to answer. */
export function DisputesPage() {
  const { t } = useText();
  const list = useList({ open: "true" });
  const loaded = useApi<DisputeList>(`disputes?${list.query}`);
  return (
    <Page
      title={t("menu.disputes")}
      actions={
        <Label className="flex items-center gap-2">
          {t("disputes.onlyOpen")}
          <Switch
            checked={list.value("open") === "true"}
            onChange={(isOn) => list.search({ open: isOn ? "true" : "false" })}
          />
        </Label>
      }
    >
      <Panel>
        <Ready of={loaded}>
          {({ disputes, count }) => (
            <>
              <DisputeTable disputes={disputes} onDone={loaded.reload} />
              <Pager list={list} count={count} />
            </>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}

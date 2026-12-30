import type { ChangeLog } from "../server";
import {
  DataTable,
  ListSearch,
  Page,
  Pager,
  Panel,
  Ready,
  Status,
  useApi,
  useList,
  useText,
} from "../ui";

/** What operators changed in the admin: who, when and what. */
export function LogsPage() {
  const { t, dateTime } = useText();
  const list = useList();
  const log = useApi<ChangeLog>(`logs/changes?${list.query}`);
  return (
    <Page title={t("menu.logs")}>
      <Panel>
        <ListSearch
          hasDays
          list={list}
          label={t("logs.search")}
          choices={[
            {
              ...{ name: "outcome", label: t("common.status") },
              options: ["DONE", "REFUSED", "FAILED"],
            },
          ]}
        />
        <Ready of={log}>
          {({ changes, count }) => (
            <>
              <DataTable
                rows={changes}
                empty={t("logs.none")}
                columns={[
                  { label: t("common.date"), cell: (row) => dateTime(row.occurred_at) },
                  { label: t("accounts.who"), cell: (row) => row.actor_email ?? "–" },
                  { label: t("logs.action"), cell: (row) => row.action },
                  { label: t("logs.on"), cell: (row) => row.resource_id ?? "–" },
                  {
                    label: t("logs.changes"),
                    cell: (row) =>
                      row.changes.map((change) => (
                        <span key={change} className="block break-words">
                          {change}
                        </span>
                      )),
                  },
                  { label: t("common.status"), cell: (row) => <Status code={row.outcome} /> },
                ]}
              />
              <Pager list={list} count={count} />
            </>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}

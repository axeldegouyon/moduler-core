import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Button, Text } from "@medusajs/ui";
import { Link } from "react-router-dom";
import { api, useAction, useApi } from "../../../lib/ui/api";
import { LOG_PAGE, LogSearch, useLogSearch } from "../../../lib/ui/log-search";
import { useText } from "../../../lib/ui/text";
import { DataTable, Pager, Panel, PublishSwitch, Ready } from "../../../lib/ui/components";

interface PageRow {
  id: string;
  type: string;
  status: string;
  role: string | null;
  updated_at: string;
  title: string;
  locales: string[];
}

interface MissingPage {
  role: string;
  locales: string[];
  /** The draft that an operator can complete. */
  page_id: string | null;
}

/** What visitors cannot read yet, although the law or the store needs it. */
function MissingPages({ pages }: { pages: MissingPage[] }) {
  const { t, words } = useText();
  if (pages.length === 0) return null;
  return (
    <div role="note" className="flex flex-col gap-2 border-b px-6 py-4">
      <Text size="small" weight="plus">
        {t("pages.missing")}
      </Text>
      <ul className="list-disc pl-5 text-sm">
        {pages.map(({ role, locales, page_id }) => (
          <li key={role}>
            {page_id ? (
              <Link to={`/content/pages/${page_id}`} className="underline">
                {words(role)}
              </Link>
            ) : (
              words(role)
            )}{" "}
            ({locales.join(", ")})
          </li>
        ))}
      </ul>
      <Text size="xsmall" className="text-ui-fg-subtle">
        {t("pages.missingHint")}
      </Text>
    </div>
  );
}

/** The pages and the articles of the store. */
export default function PagesPage() {
  const { t, words, dateTime } = useText();
  const { query, offset, setOffset, search } = useLogSearch();
  const loaded = useApi<{ pages: PageRow[]; count: number; missing: MissingPage[] }>(
    `pages?${query}`,
  );
  const { isRunning, run } = useAction(loaded.reload);
  const turn = ({ id }: PageRow, isOn: boolean) =>
    run(
      () =>
        api(`pages/${id}/status`, {
          method: "POST",
          body: { status: isOn ? "PUBLISHED" : "DRAFT" },
        }),
      t(isOn ? "publish.on" : "publish.off"),
    );
  return (
    <Panel
      title={t("menu.pages")}
      actions={
        <Button size="small" asChild>
          <Link to="/content/pages/new">{t("pages.create")}</Link>
        </Button>
      }
    >
      <LogSearch
        label={t("pages.title")}
        choice={t("pages.type")}
        outcomes={["ARTICLE", "LEGAL", "PAGE"]}
        hasDays={false}
        onSearch={search}
      />
      <Ready of={loaded}>
        {({ pages, count, missing }) => (
          <>
            <MissingPages pages={missing} />
            <DataTable
              rows={pages}
              empty={t("pages.none")}
              columns={[
                {
                  label: t("pages.title"),
                  cell: (row) => (
                    <Link to={`/content/pages/${row.id}`} className="underline">
                      {row.title}
                    </Link>
                  ),
                },
                { label: t("pages.type"), cell: (row) => words(row.type) },
                {
                  label: t("common.status"),
                  cell: (row) => (
                    <PublishSwitch
                      label={row.title}
                      isOn={row.status === "PUBLISHED"}
                      disabled={isRunning}
                      onChange={(isOn) => void turn(row, isOn)}
                    />
                  ),
                },
                { label: t("pages.role"), cell: (row) => (row.role ? words(row.role) : "–") },
                { label: t("pages.languages"), cell: (row) => row.locales.join(", ") },
                { label: t("common.updated"), cell: (row) => dateTime(row.updated_at) },
              ]}
            />
            <Pager offset={offset} limit={LOG_PAGE} count={count} onChange={setOffset} />
          </>
        )}
      </Ready>
    </Panel>
  );
}

export const config = defineRouteConfig({
  label: "menu.pages",
  translationNs: "moduler",
  rank: 1,
});

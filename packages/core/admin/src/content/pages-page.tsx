import { Link } from "react-router";
import { useSession } from "../account/session";
import type { PageList } from "../server";
import {
  Button,
  DataTable,
  ListSearch,
  Page,
  Pager,
  Panel,
  post,
  PublishSwitch,
  Ready,
  Text,
  useAction,
  useApi,
  useList,
  useText,
} from "../ui";

/** What visitors cannot read yet, although the law or the store needs it. */
function MissingPages({ pages }: { pages: PageList["missing"] }) {
  const { t, words } = useText();
  if (pages.length === 0) return null;
  return (
    <div role="note" className="flex flex-col gap-2 border-b px-6 py-4">
      <Text isStrong>{t("pages.missing")}</Text>
      <ul className="list-disc pl-5 text-sm">
        {pages.map(({ role, locales, page_id }) => (
          <li key={role}>
            {page_id ? (
              <Link to={`/content/pages/${page_id}`} className="link">
                {words(role)}
              </Link>
            ) : (
              words(role)
            )}{" "}
            ({locales.join(", ")})
          </li>
        ))}
      </ul>
      <Text isSmall isSubtle>
        {t("pages.missingHint")}
      </Text>
    </div>
  );
}

/** The pages and the articles of the store. */
export function PagesPage() {
  const { t, words, dateTime } = useText();
  const { mayWrite } = useSession();
  const list = useList();
  const loaded = useApi<PageList>(`pages?${list.query}`);
  const { isRunning, run } = useAction(loaded.reload);
  const turn = ({ id }: PageList["pages"][number], isOn: boolean) =>
    run(
      () => post(`pages/${id}/status`, { status: isOn ? "PUBLISHED" : "DRAFT" }),
      t(isOn ? "publish.on" : "publish.off"),
    );
  return (
    <Page
      title={t("menu.pages")}
      actions={
        <Button variant="primary" asChild>
          <Link to="/content/pages/new">{t("pages.create")}</Link>
        </Button>
      }
    >
      <Panel>
        <ListSearch
          list={list}
          label={t("common.search")}
          choices={[
            { name: "type", label: t("pages.type"), options: ["ARTICLE", "LEGAL", "PAGE"] },
          ]}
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
                      <Link to={`/content/pages/${row.id}`} className="link">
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
                        disabled={isRunning || !mayWrite("pages")}
                        onChange={(isOn) => void turn(row, isOn)}
                      />
                    ),
                  },
                  { label: t("pages.role"), cell: (row) => (row.role ? words(row.role) : "–") },
                  { label: t("pages.languages"), cell: (row) => row.locales.join(", ") },
                  { label: t("common.updated"), cell: (row) => dateTime(row.updated_at) },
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

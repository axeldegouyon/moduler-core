import { Link } from "react-router";
import type { EmailRow } from "../server";
import { DataTable, Page, Panel, Ready, textKey, useApi, useText } from "../ui";

/** The emails that the store sends by itself. */
export function EmailsPage() {
  const { t } = useText();
  const loaded = useApi<{ emails: EmailRow[] }>("emails");
  return (
    <Page title={t("menu.emails")}>
      <Panel>
        <Ready of={loaded}>
          {({ emails }) => (
            <DataTable
              rows={emails}
              rowKey={({ template }) => template}
              empty=""
              columns={[
                {
                  label: t("emails.name"),
                  cell: ({ template }) => (
                    <Link to={`/content/emails/${template}`} className="link">
                      {t(textKey(`email.${template}`))}
                    </Link>
                  ),
                },
                {
                  label: t("emails.about"),
                  cell: ({ group }) => t(textKey(`emailGroup.${group}`)),
                },
                { label: t("emails.subject"), cell: ({ subject }) => subject },
                { label: t("emails.changed"), cell: ({ changed }) => changed.join(", ") || "–" },
              ]}
            />
          )}
        </Ready>
      </Panel>
    </Page>
  );
}

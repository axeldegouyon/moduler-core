import { defineRouteConfig } from "@medusajs/admin-sdk";
import type { EmailGroup, EmailTemplate } from "@modulerjs/config";
import { Link } from "react-router-dom";
import { useApi } from "../../../lib/ui/api";
import { useText } from "../../../lib/ui/text";
import { DataTable, Panel, Ready } from "../../../lib/ui/components";

interface EmailRow {
  template: EmailTemplate;
  group: EmailGroup;
  subject: string;
  changed: string[];
}

/** The emails that the store sends by itself. */
export default function EmailsPage() {
  const { t } = useText();
  const loaded = useApi<{ emails: EmailRow[] }>("emails");
  return (
    <Panel title={t("menu.emails")}>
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
                  <Link to={`/content/emails/${template}`} className="underline">
                    {t(`email.${template}`)}
                  </Link>
                ),
              },
              { label: t("emails.about"), cell: ({ group }) => t(`emailGroup.${group}`) },
              { label: t("emails.subject"), cell: ({ subject }) => subject },
              { label: t("emails.changed"), cell: ({ changed }) => changed.join(", ") || "–" },
            ]}
          />
        )}
      </Ready>
    </Panel>
  );
}

export const config = defineRouteConfig({
  label: "menu.emails",
  translationNs: "moduler",
  rank: 3,
});

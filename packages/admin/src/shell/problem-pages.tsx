import { Link, useRouteError } from "react-router";
import { Button, Page, Panel, Text, useText } from "../ui";

/** An address that leads nowhere. */
export function NotFoundPage() {
  const { t } = useText();
  return (
    <Page title={t("problem.notFound")}>
      <Panel>
        <Text className="px-6 py-4">
          <Link to="/orders" className="link">
            {t("menu.orders")}
          </Link>
        </Text>
      </Panel>
    </Page>
  );
}

/** What a page that broke shows, such as one whose file is gone since the store was updated. */
export function ProblemPage() {
  const { t } = useText();
  const error = useRouteError();
  return (
    <Page title={t("problem.title")}>
      <Panel>
        <div className="flex flex-col items-start gap-3 px-6 py-4">
          <Text role="alert">{t("problem.text")}</Text>
          <Text isSmall isSubtle>
            {error instanceof Error ? error.message : null}
          </Text>
          <Button variant="primary" onClick={() => window.location.reload()}>
            {t("problem.reload")}
          </Button>
        </div>
      </Panel>
    </Page>
  );
}

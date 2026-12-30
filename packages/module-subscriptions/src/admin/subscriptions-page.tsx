import { Choice, Page, Pager, Panel, Ready, useApi, useList } from "@moduler/sdk/admin";
import type { SubscriptionList } from "./answers.ts";
import { useText } from "./text.ts";
import { SubscriptionTable } from "./subscription-table.tsx";

/** Every subscription, first those that are paid again. */
export default function SubscriptionsPage() {
  const { t } = useText();
  const list = useList({ status: "ACTIVE" });
  const loaded = useApi<SubscriptionList>(`subscriptions?${list.query}`);
  return (
    <Page
      title={t("menu.subscriptions")}
      actions={
        <Choice
          label={t("common.status")}
          value={list.value("status")}
          options={["ACTIVE", "PAUSED", "CANCELLED"]}
          onChange={(status) => list.search({ status })}
        />
      }
    >
      <Panel>
        <Ready of={loaded}>
          {({ subscriptions, count }) => (
            <>
              <SubscriptionTable
                withCustomer
                subscriptions={subscriptions}
                onDone={loaded.reload}
              />
              <Pager list={list} count={count} />
            </>
          )}
        </Ready>
      </Panel>
    </Page>
  );
}

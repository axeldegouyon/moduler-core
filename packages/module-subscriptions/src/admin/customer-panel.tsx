import { type AdminSlots, Panel, Ready, useApi } from "@moduler/sdk/admin";
import type { SubscriptionList } from "./answers.ts";
import { SubscriptionTable } from "./subscription-table.tsx";
import { useText } from "./text.ts";

/** The subscriptions of a customer, on their page. */
export default function CustomerPanel({ customerId }: AdminSlots["customer"]) {
  const { t } = useText();
  const loaded = useApi<SubscriptionList>(`subscriptions?customer_id=${customerId}&limit=100`);
  return (
    <Ready of={loaded}>
      {({ subscriptions }) =>
        subscriptions.length > 0 && (
          <Panel title={t("menu.subscriptions")}>
            <SubscriptionTable subscriptions={subscriptions} onDone={loaded.reload} />
          </Panel>
        )
      }
    </Ready>
  );
}

import { type AdminSlots, Facts, FormDrawer, Panel, Ready, useApi } from "@moduler/sdk/admin";
import { useText } from "./text.ts";

/** @param text Intervals that someone typed. @returns The numbers; the server checks them. */
const parseIntervals = (text = "") =>
  text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number);

/** How often a product can be delivered, and who receives it like this. */
export default function ProductPanel({ product, isEditor, save }: AdminSlots["product"]) {
  const { t } = useText();
  const loaded = useApi<{ subscribers: number; notice_days: number }>(
    `subscriptions/products/${product.id}`,
  );
  const { intervals = [] } = (product.modules.subscriptions ?? {}) as { intervals?: number[] };
  return (
    <Ready of={loaded}>
      {({ subscribers, notice_days: days }) => (
        <Panel
          title={t("productSubscription.title")}
          actions={
            isEditor && (
              <FormDrawer
                button={t("common.edit")}
                title={t("productSubscription.title")}
                fields={[
                  {
                    ...{ name: "intervals", label: t("productSubscription.intervals") },
                    ...{ value: intervals.join(", "), required: false },
                    hint: t("productSubscription.intervalsHint", { days }),
                  },
                ]}
                onSubmit={(values) =>
                  save({
                    modules: { subscriptions: { intervals: parseIntervals(values.intervals) } },
                  })
                }
              />
            )
          }
        >
          <Facts
            facts={[
              [
                t("productSubscription.intervals"),
                intervals.map((every) => t("subscriptions.days", { days: every })).join(", ") ||
                  t("productSubscription.none"),
              ],
              ...(subscribers > 0
                ? [[t("productSubscription.subscribers"), subscribers] as const]
                : []),
            ]}
          />
        </Panel>
      )}
    </Ready>
  );
}

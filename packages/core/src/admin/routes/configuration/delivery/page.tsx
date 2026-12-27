import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Switch, Text, usePrompt } from "@medusajs/ui";
import { useId } from "react";
import { CatalogPanel } from "../../../lib/delivery/catalog-panel";
import { CostsPanel } from "../../../lib/delivery/costs-panel";
import { PricesPanel, type Rates } from "../../../lib/delivery/prices-panel";
import {
  type Connector,
  type Supplier,
  SuppliersPanel,
} from "../../../lib/delivery/suppliers-panel";
import { api, useAction, useApi } from "../../../lib/ui/api";
import { Panel, Ready } from "../../../lib/ui/components";
import { useText } from "../../../lib/ui/text";

interface Delivery {
  /** Whether a supplier gets the next orders, or the store ships them itself. */
  is_external: boolean;
  suppliers: Supplier[];
  connectors: Connector[];
}

interface OwnRates {
  /** Null when the supplier gives its own prices. */
  rates: Rates | null;
  regions: { name: string; currency: string; countries: string[] }[];
}

/** Whether an external supplier prepares the orders. */
function ExternalSwitch({ isExternal, onDone }: { isExternal: boolean; onDone: () => void }) {
  const { t } = useText();
  const { isRunning, run } = useAction(onDone);
  const prompt = usePrompt();
  const id = useId();
  const toggle = async (isOn: boolean) => {
    const isSure = await prompt({
      title: t(isOn ? "delivery.onTitle" : "delivery.offTitle"),
      description: t(isOn ? "delivery.onText" : "delivery.offText"),
      confirmText: t(isOn ? "delivery.turnOn" : "settings.turnOff"),
      variant: "confirmation",
    });
    if (!isSure) return;
    await run(
      () => api("suppliers/external", { method: "POST", body: { is_external: isOn } }),
      t("delivery.saved"),
    );
  };
  return (
    <Panel
      title={t("delivery.external")}
      actions={
        <Switch
          id={id}
          aria-label={t("delivery.external")}
          aria-describedby={`${id}-text`}
          checked={isExternal}
          disabled={isRunning}
          onCheckedChange={toggle}
        />
      }
    >
      <Text id={`${id}-text`} size="small" className="px-6 py-4 text-ui-fg-subtle">
        {t("delivery.externalText")}
      </Text>
    </Panel>
  );
}

/** Who prepares and ships the orders, and what shipping costs. */
export default function DeliveryPage() {
  const delivery = useApi<Delivery>("suppliers");
  const prices = useApi<OwnRates>("suppliers/rates");
  const reload = () => {
    delivery.reload();
    prices.reload();
  };
  return (
    <div className="flex flex-col gap-3">
      <Ready of={delivery}>
        {({ is_external, suppliers, connectors }) => (
          <>
            <ExternalSwitch isExternal={is_external} onDone={reload} />
            {is_external && (
              <SuppliersPanel suppliers={suppliers} connectors={connectors} onDone={reload} />
            )}
            <Ready of={prices}>
              {({ rates, regions }) =>
                rates && (
                  <PricesPanel
                    rates={rates}
                    currencies={Object.fromEntries(
                      regions.flatMap(({ currency, countries }) =>
                        countries.map((country) => [country, currency]),
                      ),
                    )}
                    isExternal={is_external}
                    onDone={reload}
                  />
                )
              }
            </Ready>
            {is_external ? <CatalogPanel /> : <CostsPanel />}
          </>
        )}
      </Ready>
    </div>
  );
}

export const config = defineRouteConfig({
  label: "menu.delivery",
  translationNs: "moduler",
  rank: 2,
});

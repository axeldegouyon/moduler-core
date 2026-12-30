import { useId } from "react";
import {
  Page,
  Panel,
  post,
  Ready,
  Switch,
  Text,
  useAction,
  useApi,
  useQuestion,
} from "@moduler/sdk/admin";
import type { SupplierRates, Suppliers } from "./answers.ts";
import { CatalogPanel } from "./catalog-panel.tsx";
import { CostsPanel } from "./costs-panel.tsx";
import { PricesPanel } from "./prices-panel.tsx";
import { SuppliersPanel } from "./suppliers-panel.tsx";
import { useText } from "./text.ts";

interface OwnRates {
  /** Null when the supplier gives its own prices. */
  rates: SupplierRates;
  regions: { name: string; currency: string; countries: string[] }[];
}

/** Whether an external supplier prepares the orders. */
function ExternalSwitch({ isExternal, onDone }: { isExternal: boolean; onDone: () => void }) {
  const { t } = useText();
  const { isRunning, run } = useAction(onDone);
  const ask = useQuestion();
  const id = useId();
  const toggle = async (isOn: boolean) => {
    const isSure = await ask({
      title: t(isOn ? "delivery.onTitle" : "delivery.offTitle"),
      description: t(isOn ? "delivery.onText" : "delivery.offText"),
      confirm: t(isOn ? "delivery.turnOn" : "settings.turnOff"),
      isDanger: false,
    });
    if (!isSure) return;
    await run(
      () => post("product-physical/suppliers/external", { is_external: isOn }),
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
          onChange={toggle}
        />
      }
    >
      <Text id={`${id}-text`} className="px-6 py-4 text-subtle">
        {t("delivery.externalText")}
      </Text>
    </Panel>
  );
}

/** Who prepares and ships the orders, and what shipping costs. */
export default function DeliveryPage() {
  const { t } = useText();
  const delivery = useApi<Suppliers>("product-physical/suppliers");
  const prices = useApi<OwnRates>("product-physical/suppliers/rates");
  const reload = () => {
    delivery.reload();
    prices.reload();
  };
  return (
    <Page title={t("menu.delivery")}>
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
    </Page>
  );
}

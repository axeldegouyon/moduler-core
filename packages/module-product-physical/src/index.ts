import { defineModule } from "@moduler/sdk";
import { settings } from "./settings.ts";

/** Products that are kept in stock, then delivered to an address. */
export default defineModule({
  family: "product",
  name: "physical",
  title: "Physical products",
  settings,
  productKind: { isDelivered: true, needsSafety: true, withdrawal: "delivery" },
  access: {
    ...{ orders: "care", "to-ship": "care", stock: "shared", supplier: "management" },
    suppliers: "owners",
  },
  check: ({ freeOver }, { regions }) => {
    const sold = new Set(regions.map(({ currency }) => currency));
    return Object.keys(freeOver)
      .filter((currency) => !sold.has(currency))
      .map((currency) => `freeOver: no region sells in ${currency}`);
  },
});

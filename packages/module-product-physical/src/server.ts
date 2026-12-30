import { defineFeature, jobOf, ownTables } from "@moduler/sdk/feature";
import { PhysicalFields } from "./fields.ts";
import { ALERTS } from "./i18n/index.ts";
import physicalModule from "./index.ts";
import { costsOfDays, physicalKind } from "./kind.ts";
import { PhysicalDesk } from "./orders/desk.ts";
import { handOff, OrderProgress, readProgress } from "./orders/progress.ts";
import { openReturn, Returns } from "./orders/returns.ts";
import { routes, type Services } from "./routes.ts";
import { ShippingQuotes } from "./shipping/quotes.ts";
import { Stock } from "./stock/stock.ts";
import { SupplierDesk } from "./supply/desk.ts";
import { hasOwnRates, SupplierGateways } from "./supply/gateways.ts";
import { SupplierOrders } from "./supply/supplier-orders.ts";
import { Suppliers } from "./supply/suppliers.ts";
import { SupplierSync } from "./supply/sync.ts";
import type { PhysicalTables } from "./tables.ts";

export default defineFeature(physicalModule, {
  tables: ownTables<PhysicalTables>(
    ...(["variant_weight", "stock_location", "stock_level", "stock_reservation"] as const),
    ...(["supplier", "supplier_product", "shipping_method", "shipping_rate"] as const),
    ...(["supplier_order", "supplier_order_line", "shipment", "return", "return_line"] as const),
  ),
  routes,
  alerts: ALERTS,
  build(core) {
    const { db, config } = core;
    const stock = new Stock(core);
    const fields = new PhysicalFields({ ...core, stock });
    const quotes = new ShippingQuotes(core);
    const gateways = new SupplierGateways(core);
    const suppliers = new Suppliers({ ...core, gateways });
    const supplierSync = new SupplierSync({ ...core, suppliers, stock });
    const supplierOrders = new SupplierOrders({ db, suppliers });
    const progress = new OrderProgress({ ...core, suppliers, supplierOrders, stock });
    const returns = new Returns({ ...core, supplierOrders, stock });
    const services: Services = {
      ...{ config, orders: core.orders, products: core.products },
      ...{ desk: new PhysicalDesk({ db }), progress, returns, stock, suppliers, supplierSync },
      supplierDesk: new SupplierDesk({ db, config, gateways, suppliers, sync: supplierSync }),
    };
    return {
      services,
      products: physicalKind({
        ...core,
        ...{ fields, stock, quotes, supplierOrders, progress, returns },
      }),
      async prepare() {
        const supplier = await suppliers.ensureActive();
        // The prices of the store are kept by country, and the countries may have changed.
        if (hasOwnRates(supplier) || !(await quotes.areKnown(db))) await supplierSync.rates();
      },
      jobs: [
        jobOf(handOff, ({ id }) => progress.send(id)),
        jobOf(
          readProgress,
          ({ id, source }) => progress.refresh(id, source),
          ({ id }, error) => progress.notRead(id, error),
        ),
        jobOf(
          openReturn,
          ({ id }) => returns.open(id),
          ({ id }) => returns.notOpened(id),
        ),
      ],
      tasks: [
        { name: "release-orders", cron: "5-59/10 * * * *", run: () => progress.releaseAll() },
        { name: "alert-waiting-orders", cron: "0 * * * *", run: () => progress.alertWaiting() },
        { name: "follow-orders", cron: "0 */2 * * *", run: () => progress.followAll() },
        { name: "sync-supplier-catalog", cron: "20 * * * *", run: () => supplierSync.catalog() },
        { name: "sync-shipping-rates", cron: "0 3 * * *", run: () => supplierSync.rates() },
      ],
      hooks: {
        "product.saved": (own, product) => fields.save(own, product),
        "products.read": (own, { ids }) => fields.read(own, ids),
        "products.costs": (own, about) => quotes.costs(own, about),
        "days.costs": costsOfDays,
        "person.export": (own, { orderIds }) => returns.export(own, orderIds),
        "module.stopping": async (_own, { family, name }) => {
          const used = family === "supplier" ? await suppliers.usedBy(name) : null;
          return used ? `${used} uses it` : undefined;
        },
      },
    };
  },
});

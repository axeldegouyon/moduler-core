import { defineAdmin } from "@moduler/sdk/admin";
import { ADMIN } from "./i18n/index.ts";

export default defineAdmin({
  texts: ADMIN,
  menu: [
    { section: "orders", label: "menu.toShip", page: "to-ship", area: "to-ship" },
    { section: "products", label: "menu.stock", page: "stock", area: "stock" },
    { section: "configuration", label: "menu.delivery", page: "delivery", area: "suppliers" },
  ],
  pages: {
    "to-ship": () => import("./admin/to-ship-page.tsx"),
    stock: () => import("./admin/stock-page.tsx"),
    delivery: () => import("./admin/delivery-page.tsx"),
  },
  slots: {
    order: () => import("./admin/order-panel.tsx"),
    variant: () => import("./admin/variant-fields.tsx"),
  },
});

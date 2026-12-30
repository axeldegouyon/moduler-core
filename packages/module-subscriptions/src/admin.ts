import { defineAdmin } from "@moduler/sdk/admin";
import { ADMIN } from "./i18n/index.ts";

export default defineAdmin({
  texts: ADMIN,
  menu: [{ section: "customers", label: "menu.subscriptions" }],
  pages: { "": () => import("./admin/subscriptions-page.tsx") },
  slots: {
    customer: () => import("./admin/customer-panel.tsx"),
    product: () => import("./admin/product-panel.tsx"),
  },
});

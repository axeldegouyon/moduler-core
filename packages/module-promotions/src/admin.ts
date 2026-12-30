import { defineAdmin } from "@moduler/sdk/admin";
import { ADMIN } from "./i18n/index.ts";

export default defineAdmin({
  texts: ADMIN,
  menu: [{ section: "offers", label: "menu.promotions" }],
  pages: {
    "": () => import("./admin/promotions-page.tsx"),
    ":id": () => import("./admin/promotion-page.tsx"),
  },
});

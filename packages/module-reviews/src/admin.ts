import { defineAdmin } from "@moduler/sdk/admin";
import { ADMIN } from "./i18n/index.ts";

export default defineAdmin({
  texts: ADMIN,
  menu: [{ section: "customers", label: "menu.reviews" }],
  pages: { "": () => import("./admin/reviews-page.tsx") },
});

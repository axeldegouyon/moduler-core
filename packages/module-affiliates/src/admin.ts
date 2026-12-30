import { defineAdmin } from "@moduler/sdk/admin";
import { Megaphone } from "lucide-react";
import { ADMIN } from "./i18n/index.ts";

export default defineAdmin({
  texts: ADMIN,
  menu: [{ section: { label: "menu.affiliates", icon: Megaphone }, label: "menu.affiliates" }],
  pages: { "": () => import("./admin/affiliates-page.tsx") },
});

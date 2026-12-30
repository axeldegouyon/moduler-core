import { defineAdmin } from "@moduler/sdk/admin";
import { ChartColumn } from "lucide-react";
import { ADMIN } from "./i18n/index.ts";

export default defineAdmin({
  texts: ADMIN,
  menu: [
    {
      section: { label: "menu.results", icon: ChartColumn },
      ...{ label: "menu.economics", area: "days" },
    },
  ],
  pages: { "": () => import("./admin/results-page.tsx") },
});

import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Newspaper } from "@medusajs/icons";
import { Navigate } from "react-router-dom";

/** The pages about what the shop says. This one only opens the first of them. */
export default function ContentPage() {
  return <Navigate to="/content/pages" replace />;
}

export const config = defineRouteConfig({
  label: "menu.content",
  translationNs: "moduler",
  icon: Newspaper,
  rank: 1,
});

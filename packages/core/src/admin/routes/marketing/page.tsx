import { defineRouteConfig } from "@medusajs/admin-sdk";
import { Channels } from "@medusajs/icons";
import { Navigate } from "react-router-dom";

/** The pages about what brings customers. This one only opens the first of them. */
export default function MarketingPage() {
  return <Navigate to="/marketing/reviews" replace />;
}

export const config = defineRouteConfig({
  label: "menu.marketing",
  translationNs: "moduler",
  icon: Channels,
  rank: 2,
});

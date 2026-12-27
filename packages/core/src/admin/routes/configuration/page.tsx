import { defineRouteConfig } from "@medusajs/admin-sdk";
import { CogSixTooth } from "@medusajs/icons";
import { Navigate } from "react-router-dom";

/** The pages about how the store works. This one only opens the first of them. */
export default function ConfigurationPage() {
  return <Navigate to="/configuration/store" replace />;
}

export const config = defineRouteConfig({
  label: "menu.configuration",
  translationNs: "moduler",
  icon: CogSixTooth,
  rank: 4,
});

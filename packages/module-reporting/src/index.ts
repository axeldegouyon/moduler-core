import { defineModule } from "@moduler/sdk";
import { settings } from "./settings.ts";

/** What the products and the days earn. */
export default defineModule({
  family: "feature",
  name: "reporting",
  title: "Margins and profit",
  settings,
  access: { economics: "management", days: "management", "ad-spend": "management" },
});

import { defineModule } from "@moduler/sdk";
import { settings } from "./settings.ts";

/** Discounts, with a code or without one, and the codes given to one person. */
export default defineModule({
  family: "feature",
  name: "promotions",
  title: "Promotions",
  settings,
  access: { "": "shared" },
});

import { defineIntegration } from "@modulerjs/config";
import { sandboxSettings } from "@modulerjs/config/sandbox";

/** An analytics tool that only shows what it receives. For development only. */
export const analyticsSandbox = defineIntegration({
  family: "analytics",
  name: "sandbox",
  settings: sandboxSettings,
  purposes: () => ["ANALYTICS"],
  receivesEvents: true,
  forBrowser: () => ({}),
});

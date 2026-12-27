import { defineIntegration } from "@modulerjs/config";
import { sandboxSettings } from "@modulerjs/config/sandbox";

/** A marketing tool that sends nothing and says what it was asked. For development only. */
export const marketingSandbox = defineIntegration({
  family: "marketing",
  name: "sandbox",
  settings: sandboxSettings,
});

import { defineIntegration } from "@modulerjs/config";
import { sandboxSettings } from "@modulerjs/config/sandbox";

/** A CDN that keeps nothing and says what it was asked to forget. For development only. */
export const cdnSandbox = defineIntegration({
  family: "cdn",
  name: "sandbox",
  settings: sandboxSettings,
});

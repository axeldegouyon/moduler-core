import { defineIntegration } from "@modulerjs/config";
import { sandboxSettings } from "@modulerjs/config/sandbox";

/** Emails that stay on this computer, to read them in a browser. For development only. */
export const emailSandbox = defineIntegration({
  family: "email",
  name: "sandbox",
  settings: sandboxSettings,
});

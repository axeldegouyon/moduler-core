import { defineModule } from "@moduler/config";
import { sandboxSettings } from "@moduler/config/sandbox";

/** A CDN that keeps nothing and says what it was asked to forget. For development only. */
export const cdnSandbox = defineModule({
  family: "cdn",
  name: "sandbox",
  title: "Sandbox",
  isSandbox: true,
  settings: sandboxSettings,
});

export default cdnSandbox;

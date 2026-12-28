import { defineModule } from "@moduler/config";
import { sandboxSettings } from "@moduler/config/sandbox";

/** A marketing tool that sends nothing and says what it was asked. For development only. */
export const marketingSandbox = defineModule({
  family: "marketing",
  name: "sandbox",
  title: "Sandbox",
  isSandbox: true,
  settings: sandboxSettings,
});

export default marketingSandbox;

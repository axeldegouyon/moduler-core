import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.accessToken": "Zugriffstoken",
  "setting.pixelId": "Pixel-ID",
  "setting.apiVersion": "API-Version",
  "setting.testEventCode": "Test-Event-Code (nach dem Test entfernen)",
};

/** What the store adds to its own pages, once the module is on, in German. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Meta**: das Meta-Pixel, das unsere Werbung misst (\`_fbp\`, 3 Monate).`,
};

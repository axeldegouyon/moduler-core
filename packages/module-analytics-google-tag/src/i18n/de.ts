import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.purchaseLabel": "Label der Kauf-Conversion",
  "setting.tagId": "Google-Ads-Tag (AW-…)",
};

/** What the store adds to its own pages, once the module is on, in German. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Google Ads**: was von unserer Werbung kommt (\`_gcl_au\`, 3 Monate).`,
};

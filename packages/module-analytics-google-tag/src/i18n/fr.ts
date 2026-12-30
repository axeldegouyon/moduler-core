import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.purchaseLabel": "Libellé de la conversion d’achat",
  "setting.tagId": "Balise Google Ads (AW-…)",
};

/** What the store adds to its own pages, once the module is on, in French. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Google Ads** : ce qui vient de nos publicités (\`_gcl_au\`, 3 mois).`,
};

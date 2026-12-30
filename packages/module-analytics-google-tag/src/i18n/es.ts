import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.purchaseLabel": "Etiqueta de la conversión de compra",
  "setting.tagId": "Etiqueta de Google Ads (AW-…)",
};

/** What the store adds to its own pages, once the module is on, in Spanish. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Google Ads**: lo que viene de nuestros anuncios (\`_gcl_au\`, 3 meses).`,
};

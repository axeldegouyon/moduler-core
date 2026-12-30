import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.hostUrl": "Dirección a la que van los datos, si no es la del script",
  "setting.scriptUrl": "Dirección del script",
  "setting.sessionReplay": "Grabar las visitas de quienes lo aceptan",
  "setting.websiteId": "ID del sitio web",
};

/** What the store adds to its own pages, once the module is on, in Spanish. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Audiencia**: contamos las visitas con una herramienta que no usa cookies y no te reconoce, por lo que no necesita consentimiento. Solo con tu consentimiento, también puede grabar cómo se usan las páginas, sin lo que escribes.`,
};

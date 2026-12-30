import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.hostUrl": "Adresse für die Daten, falls nicht die des Skripts",
  "setting.scriptUrl": "Adresse des Skripts",
  "setting.sessionReplay": "Besuche derer aufzeichnen, die zustimmen",
  "setting.websiteId": "Website-ID",
};

/** What the store adds to its own pages, once the module is on, in German. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Statistik**: Wir zählen Besuche mit einem Tool, das keine Cookies verwendet und Sie nicht wiedererkennt; dafür ist keine Einwilligung nötig. Nur mit Ihrer Einwilligung kann es außerdem aufzeichnen, wie die Seiten genutzt werden, ohne Ihre Eingaben.`,
};

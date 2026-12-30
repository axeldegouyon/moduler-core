import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.accessToken": "Jeton d’accès",
  "setting.pixelId": "Identifiant du pixel",
  "setting.apiVersion": "Version de l’API",
  "setting.testEventCode": "Code d’événement de test (à retirer après le test)",
};

/** What the store adds to its own pages, once the module is on, in French. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Meta** : le pixel Meta, qui mesure nos publicités (\`_fbp\`, 3 mois).`,
};

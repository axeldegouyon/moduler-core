import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.hostUrl": "Adresse où vont les données, si ce n’est pas celle du script",
  "setting.scriptUrl": "Adresse du script",
  "setting.sessionReplay": "Enregistrer les visites de ceux qui l’acceptent",
  "setting.websiteId": "Identifiant du site",
};

/** What the store adds to its own pages, once the module is on, in French. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Audience** : nous comptons les visites avec un outil sans cookie, qui ne vous reconnaît pas : il ne demande pas de consentement. Seulement avec votre accord, il peut aussi enregistrer l’utilisation des pages, sans ce que vous saisissez.`,
};

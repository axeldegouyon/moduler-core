import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.clientId": "Identifiant client",
  "setting.clientSecret": "Secret client",
  "setting.environment": "Environnement",
  "setting.payoutsWebhookId": "Identifiant du webhook des versements, pour les affiliés",
  "setting.webhookId": "Identifiant du webhook",
};

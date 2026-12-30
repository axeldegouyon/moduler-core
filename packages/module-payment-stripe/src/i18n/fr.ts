import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.connectWebhookSecret": "Secret du webhook Connect, pour les versements aux affiliés",
  "setting.paymentMethodConfiguration": "Configuration des moyens de paiement",
  "setting.publishableKey": "Clé publique",
  "setting.secretKey": "Clé secrète",
  "setting.webhookSecret": "Secret du webhook",
};

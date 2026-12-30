import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.connectWebhookSecret": "Secret des Connect-Webhooks, für Auszahlungen an Partner",
  "setting.paymentMethodConfiguration": "Konfiguration der Zahlungsmethoden",
  "setting.publishableKey": "Veröffentlichbarer Schlüssel",
  "setting.secretKey": "Geheimer Schlüssel",
  "setting.webhookSecret": "Webhook-Secret",
};

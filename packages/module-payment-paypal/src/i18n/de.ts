import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.clientId": "Client-ID",
  "setting.clientSecret": "Client-Secret",
  "setting.environment": "Umgebung",
  "setting.payoutsWebhookId": "ID des Auszahlungs-Webhooks, für Partner",
  "setting.webhookId": "Webhook-ID",
};

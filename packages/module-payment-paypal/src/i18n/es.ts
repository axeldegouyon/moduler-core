import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.clientId": "ID de cliente",
  "setting.clientSecret": "Secreto de cliente",
  "setting.environment": "Entorno",
  "setting.payoutsWebhookId": "ID del webhook de pagos, para los afiliados",
  "setting.webhookId": "ID del webhook",
};

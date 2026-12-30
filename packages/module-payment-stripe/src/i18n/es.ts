import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.connectWebhookSecret": "Secreto del webhook de Connect, para los pagos a afiliados",
  "setting.paymentMethodConfiguration": "Configuración de los métodos de pago",
  "setting.publishableKey": "Clave publicable",
  "setting.secretKey": "Clave secreta",
  "setting.webhookSecret": "Secreto del webhook",
};

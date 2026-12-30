import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.accessToken": "Token de acceso",
  "setting.pixelId": "ID del píxel",
  "setting.apiVersion": "Versión de la API",
  "setting.testEventCode": "Código de evento de prueba (quítelo tras la prueba)",
};

/** What the store adds to its own pages, once the module is on, in Spanish. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Meta**: el píxel de Meta, que mide nuestros anuncios (\`_fbp\`, 3 meses).`,
};

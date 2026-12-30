import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** The first emails of the campaigns, in Spanish. */
export const campaigns: TextsLike<typeof en.campaigns> = {
  cart_abandoned: [
    {
      subject: "Tu carrito te espera",
      text: ["Has dejado artículos en tu carrito. Siguen ahí por si los quieres."],
      action: "Volver a mi carrito",
    },
    {
      subject: "¿Todavía lo estás pensando?",
      text: [
        "Tu carrito sigue abierto. Si tienes alguna pregunta antes de comprar, responde a este correo.",
      ],
      action: "Volver a mi carrito",
    },
    {
      subject: "Una oferta para tu carrito",
      text: ["Usa el código {coupon_code} en tu carrito. Funciona una sola vez."],
      action: "Usar mi código",
    },
  ],
  browse_abandoned: {
    subject: "¿Has encontrado lo que buscabas?",
    text: [
      "Hace poco has mirado nuestros productos. Si tienes dudas, responde a este correo: podemos ayudarte.",
    ],
    action: "Ir a la tienda",
  },
  how_to_use: {
    subject: "Primeros pasos con tu pedido",
    text: ["Escriba aquí cómo se usan los productos de la tienda."],
    action: "Ir a la tienda",
  },
  review_request: {
    subject: "¿Qué te parece tu pedido?",
    text: [
      "Hace un tiempo que tienes tu pedido. Tu opinión, buena o mala, ayuda a otros clientes a elegir.",
    ],
    action: "Dar mi opinión",
  },
  cross_sell: {
    subject: "¿Es hora de volver a pedir?",
    text: [
      "Puede que tu último pedido se esté acabando. Puedes pedir los mismos artículos en unos clics.",
    ],
    action: "Ir a la tienda",
  },
  customer_inactive: [
    {
      subject: "Hace tiempo que no te vemos",
      text: ["Hace tiempo que no pasas por aquí. Estas son las novedades de la tienda."],
      action: "Ir a la tienda",
    },
    {
      subject: "Un código para tu próximo pedido",
      text: ["Usa el código {coupon_code} en tu próximo pedido. Funciona una sola vez."],
      action: "Usar mi código",
    },
  ],
};

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.adminKey": "Clave de administración",
  "setting.marketingGroupId": "ID del grupo de suscripción (un UUID nuevo)",
  "setting.url": "Dirección",
  "setting.workspaceId": "ID del espacio de trabajo",
  "setting.writeKey": "Clave de escritura",
};

/** The end of each campaign. */
export const labels: TextsLike<typeof en.labels> = { unsubscribe: "Darme de baja" };

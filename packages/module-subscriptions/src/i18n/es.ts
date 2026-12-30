import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "code.POSTPONED": "Aplazado",
  "code.SKIPPED": "Omitido",
  "code.SUBSCRIPTION": "Una suscripción",
  "menu.subscriptions": "Suscripciones",

  "productSubscription.title": "Suscripción",
  "productSubscription.none": "Solo se vende por unidad.",
  "productSubscription.disabled":
    "Las suscripciones están desactivadas en esta tienda: actívelas en los ajustes.",
  "productSubscription.intervals": "Frecuencias en días",
  "productSubscription.intervalsHint":
    "Sepáralas con comas, por ejemplo 14, 30, 45. Cada una debe superar el preaviso antes de un cobro ({days} días).",

  "subscriptions.none": "No hay suscripciones aquí.",
  "subscriptions.customer": "Cliente",
  "subscriptions.every": "Frecuencia",
  "subscriptions.days": { by: "days", one: "Cada día", other: "Cada {days} días" },
  "subscriptions.next": "Próximo cobro",
  "subscriptions.last": "Última entrega",
  "subscriptions.renewals": "Renovaciones",
  "subscriptions.cancel": "Cancelar la suscripción",
  "subscriptions.cancelTitle": "¿Cancelar esta suscripción?",
  "subscriptions.cancelText": "No se hará ningún otro cobro y el cliente recibirá un correo.",
  "subscriptions.cancelled": "Suscripción cancelada",
  "email.subscription_renewal_notice": "Próxima entrega",
  "email.subscription_last_delivery": "Última entrega",
  "email.subscription_payment_failed": "Pago rechazado",
  "email.subscription_paused": "Suscripción en pausa",
  "email.subscription_postponed": "Entrega aplazada",
  "email.subscription_cancelled": "Suscripción cancelada",
  "email.subscription_unavailable": "Producto retirado",
  "emailValue.renewal_on": "Fecha del próximo pago",
  "emailValue.amount_text": "Importe cobrado",
  "setting.discountPercent": "Descuento (%)",
  "setting.noticeDays": "Días entre el aviso y el cobro",
  "setting.postponeDays": "Días que espera una entrega sin existencias",
  "setting.retryAttempts": "Intentos de pago",
  "setting.retryDays": "Días durante los que se reintenta el pago",
  "setting.mandateVersion": "Versión del texto de acuerdo",
  "setting.linkDays": "Suscripción (días)",
  "emailGroup.subscriptions": "Suscripciones",
  "productSubscription.subscribers": "Suscripciones",
  "off.title": "¿Desactivar las suscripciones?",
  "off.text":
    "No se cobra a nadie ni se renueva nada mientras están desactivadas. Continúan cuando se vuelven a activar.",
};

/** What the shop shows, in Spanish. */
export const shop: TextsLike<typeof en.shop> = {
  "subscription.next": "Próximo cobro el {date}: {amount}",
  "subscription.last":
    "Es la última entrega: ya no ofrecemos esta suscripción con esta frecuencia.",
  "subscription.keep": "Elige otra frecuencia para conservarla.",
  "subscription.every": "Cada",
  "subscription.days": { by: "days", one: "día", other: "{days} días" },
  "subscription.skip": "Omitir la próxima entrega",
  "subscription.pause": "Pausar",
  "subscription.resume": "Reanudar",
  "subscription.cancel": "Cancelar mi suscripción",
  "subscription.cancelConfirm": "Sí, cancelarla",
  "subscription.ACTIVE": "Activa",
  "subscription.PAUSED": "En pausa",
  "subscription.CANCELLED": "Cancelada",
  "subscription.pay": "Pagar ahora",
  "subscription.paid": "Pago recibido. Gracias.",
  "subscription.manage": "Cambiar mi tarjeta, dirección o cantidad",
  "subscription.invalid": "Este enlace ha caducado. Inicia sesión para gestionar tu suscripción.",
  "subscription.address": "Entregar en",
  "subscription.card": "Pagar con",
  "subscription.saved": "Tu suscripción está actualizada.",
  "subscribe.once": "Compra única",
  "subscribe.title": "Suscribirse",
  "subscribe.save": "Suscríbete y ahorra un {percent} %",
  "subscribe.every": { by: "days", one: "Cada día", other: "Cada {days} días" },
  "subscribe.info": {
    by: "days",
    one: "{price}, que se cobran cada día. Omite una entrega, pausa o cancela en línea cuando quieras.",
    other:
      "{price}, que se cobran cada {days} días. Omite una entrega, pausa o cancela en línea cuando quieras.",
  },
  "subscribe.signIn": "Inicia sesión para suscribirte",
  "subscription.each": {
    by: "days",
    one: "Suscripción, cada día",
    other: "Suscripción, cada {days} días",
  },
  "subscribe.agreement": {
    by: "days",
    one: "Autorizo a {store} a cobrar {amount} en esta tarjeta cada día, hasta que cancele en línea. El próximo cobro será el {date}.",
    other:
      "Autorizo a {store} a cobrar {amount} en esta tarjeta cada {days} días, hasta que cancele en línea. El próximo cobro será el {date}.",
  },
  "subscribe.agreementNeeded": "Acepta los cobros automáticos para suscribirte.",
  "subscription.title": "Tus suscripciones",
  "subscription.none": "No tienes suscripciones.",
};

/** What the operators are alerted about, in Spanish. */
export const alerts: TextsLike<typeof en.alerts> = {
  "renewalPostponed.title": "Se ha aplazado la renovación de una suscripción",
  "renewalPostponed.text": "{id} al {date}: {error}",
};

/** The emails, before an operator changes them, in Spanish. */
export const emails: TextsLike<typeof en.emails> = {
  subscription_renewal_notice: {
    subject: "Tu próxima entrega, el {renewal_on}",
    text: [
      "Hola, {first_name}:",
      "El {renewal_on} cobraremos {amount_text} en tu tarjeta guardada y enviaremos los artículos indicados más abajo.",
      "Hasta entonces puedes omitir esta entrega, cambiar tu suscripción o cancelarla.",
    ],
    action: "Gestionar mi suscripción",
  },
  subscription_last_delivery: {
    subject: "Tu última entrega, el {renewal_on}",
    text: [
      "Hola, {first_name}:",
      "El {renewal_on} cobraremos {amount_text} en tu tarjeta guardada y enviaremos los artículos indicados más abajo.",
      "Es la última entrega de tu suscripción, porque ya no la ofrecemos con esta frecuencia. Después terminará automáticamente y no haremos ningún otro cobro.",
      "Hasta entonces puedes cancelarla, o conservarla eligiendo otra frecuencia si el producto aún tiene alguna.",
    ],
    action: "Gestionar mi suscripción",
  },
  subscription_payment_failed: {
    subject: "Tu pago no se ha completado",
    text: [
      "Hola, {first_name}:",
      "No hemos podido cobrar {amount_text} por tu suscripción. Confirma el pago o usa otra tarjeta; volveremos a intentarlo dentro de unos días.",
    ],
    action: "Pagar o cambiar de tarjeta",
  },
  subscription_paused: {
    subject: "Tu suscripción está en pausa",
    text: [
      "Hola, {first_name}:",
      "No hemos podido cobrar en tu tarjeta después de varios intentos, así que tu suscripción está en pausa. No cobraremos ni enviaremos nada hasta que la reanudes.",
    ],
    action: "Reanudar mi suscripción",
  },
  subscription_postponed: {
    subject: "Tu próxima entrega se ha aplazado",
    text: [
      "Hola, {first_name}:",
      "Por ahora no podemos enviar tu próxima entrega, así que no hemos cobrado nada. Volveremos a intentarlo el {renewal_on}.",
    ],
    action: "Gestionar mi suscripción",
  },
  subscription_cancelled: {
    subject: "Tu suscripción está cancelada",
    text: ["Hola, {first_name}:", "Tu suscripción está cancelada. No haremos ningún otro cobro."],
    action: "Ver mi suscripción",
  },
  subscription_unavailable: {
    subject: "Tu suscripción ha terminado",
    text: [
      "Hola, {first_name}:",
      "Ya no vendemos el producto de abajo, así que tu suscripción ha terminado. No haremos ningún otro cobro.",
    ],
    action: "Ver mi suscripción",
  },
};

/** What the store adds to its own pages, once the module is on, in Spanish. */
export const pages: TextsLike<typeof en.pages> = {
  terms: `## Suscripciones

Esta sección se aplica a los productos que se venden por suscripción.

- **Pedido.** Eliges cada cuánto se entrega un producto entre las frecuencias de su página. Antes de pagar ves el precio, la frecuencia y el total de las próximas entregas, y aceptas los pagos automáticos.
- **Pago.** La primera entrega se paga con tu pedido. Cada una de las siguientes se cobra en tu tarjeta guardada en su fecha. Te indicamos el importe y la fecha por correo electrónico al menos {{subscriptions.noticeDays}} días antes. Nunca cobramos un importe mayor sin haberte avisado.
- **Cambios.** En tu [cuenta](/account), o con el enlace de nuestros correos, puedes omitir una entrega o cancelar. En tu cuenta también puedes pausar la suscripción o cambiar la frecuencia, la cantidad, la dirección o la tarjeta.
- **Duración.** La suscripción no tiene un periodo mínimo. Puedes cancelarla en línea en cualquier momento y sin coste: después no se cobra nada más.
- **Pago rechazado.** Hacemos {{subscriptions.retryAttempts}} intentos en {{subscriptions.retryDays}} días y después la suscripción se pausa. No se envía nada sin pago.
- **Producto no disponible.** La entrega se aplaza {{subscriptions.postponeDays}} días y mientras tanto no se cobra nada.
- **Fin de una oferta.** Cuando dejamos de ofrecer un producto por suscripción, o con tu frecuencia, recibes una entrega más y después tu suscripción termina automáticamente. Te avisamos por correo electrónico. Puedes conservarla eligiendo otra frecuencia, si el producto aún tiene alguna.
- **Desistimiento.** El derecho de desistimiento se aplica a tu suscripción y a los productos que recibes, como se explica más arriba.`,
};

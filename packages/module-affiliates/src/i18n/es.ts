import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "code.affiliate": "Afiliado",
  "code.weekly": "Cada semana",
  "code.monthly": "Cada mes",
  "menu.affiliates": "Afiliados",

  "affiliates.intro": "Una comisión se aprueba cuando termina el plazo de devolución de su pedido.",
  "affiliates.add": "Añadir un afiliado",
  "affiliates.added": "Afiliado añadido",
  "affiliates.saved": "Afiliado guardado",
  "affiliates.none": "Todavía no hay afiliados.",
  "affiliates.affiliate": "Afiliado",
  "affiliates.handle": "Identificador",
  "affiliates.handleHint": "Se usa en el enlace: minúsculas, cifras y guiones.",
  "affiliates.percent": "Comisión (%)",
  "affiliates.percentHint":
    "Se aplica a los próximos pedidos. Vacío: el porcentaje por defecto de la tienda.",
  "affiliates.codes": "Códigos",
  "affiliates.codesHint": "Códigos de promociones existentes, separados por comas.",
  "affiliates.rate": "Porcentaje",
  "affiliates.owed": "Pendiente de pago",
  "affiliates.paidBy": "Se paga con",
  "affiliates.notChosen": "Sin elegir",
  "affiliates.people": "Personas y códigos",

  "commissions.title": "Comisiones",
  "commissions.month": "Mes",
  "commissions.mark": {
    by: "count",
    one: "Marcar {count} como pagada",
    other: "Marcar {count} como pagadas",
  },
  "commissions.markTitle": "Registrar un pago hecho fuera de la tienda",
  "commissions.markText": "El afiliado ve estas comisiones como pagadas.",
  "commissions.paymentRef": "Referencia del pago",
  "commissions.marked": "Comisiones marcadas como pagadas",
  "commissions.none": "No hay comisiones aquí.",
  "commissions.choose": "Elegir la comisión de {name}",
  "commissions.refund": "Reembolso",
  "commissions.base": "Base",
  "commissions.commission": "Comisión",

  "payouts.title": "Pagos a afiliados",
  "payouts.prepare": "Preparar los pagos",
  "payouts.prepared": "Pagos preparados con lo que se debe",
  "payouts.approve": "Aprobar y enviar",
  "payouts.approved": "Pagos aprobados y enviados",
  "payouts.none": "Todavía no hay pagos.",
  "payouts.choose": "Elegir el pago de {name}",
  "payouts.provider": "Proveedor de pago",
  "payouts.details": "Detalles",
  "email.affiliate_sign_in": "Enlace de acceso de un afiliado",
  "email.affiliate_payout_method_missing": "Forma de cobro por elegir",
  "email.affiliate_payout_method_changed": "Forma de cobro modificada",
  "emailValue.provider": "Servicio de pago",
  "setting.defaultCommissionRate": "Comisión predeterminada (0,1 = 10 %)",
  "setting.attributionWindowDays": "Días que cuenta un enlace tras una visita",
  "setting.payoutSchedule": "Pagos",
  "setting.payoutMinimum": "Pago mínimo",
  "setting.payoutAutomatic": "Enviar los pagos sin aprobación",
  "setting.payoutProviders": "Pagos enviados por (ninguno: usted paga a mano)",
  "setting.sessionDays": "Días que un afiliado sigue conectado",
  "off.title": "¿Desactivar los afiliados?",
  "off.text":
    "Los enlaces y los códigos dejan de generar comisiones. Las ya ganadas se pagan igualmente.",
  "emailGroup.affiliates": "Afiliados",
};

/** What the shop shows, in Spanish. */
export const shop: TextsLike<typeof en.shop> = {
  "affiliate.welcome": "{name} nos recomienda",
  "affiliate.code": "Usa el código {code} en tu pedido",
  "affiliate.apply": "Aplicar el código",
  "affiliate.applied": "El código {code} se aplica a tu carrito",
  "affiliate.shop": "Ver los productos",
  "affiliate.signIn": "Acceso para afiliados",
  "affiliate.link": "Tu enlace",
  "affiliate.codes": "Tus códigos",
  "affiliate.rate": "Tu comisión: {rate} %",
  "affiliate.totals": "Tus comisiones",
  "affiliate.payouts": "Tus pagos",
  "affiliate.nothing": "Nada todavía.",
  "affiliate.PENDING": "A la espera del fin del plazo de devolución",
  "affiliate.APPROVED": "Aprobada",
  "affiliate.PAID": "Pagada",
  "affiliate.VOIDED": "Anulada",
  "affiliate.SENT": "En camino",
  "affiliate.FAILED": "Fallido",
  "affiliate.method": "Cómo recibes tus pagos",
  "affiliate.methodReady": "Pago con {provider}",
  "affiliate.methodMissing": "Elige cómo quieres recibir tus pagos.",
  "affiliate.payoutEmail": "Tu correo en {provider}",
  "affiliate.useMethod": "Recibir mis pagos con {provider}",
  "affiliate.signInAgain":
    "Por tu seguridad, inicia sesión de nuevo para cambiar cómo recibes tus pagos.",
  "affiliate.footer": "Afiliados",
};

/** What the operators are alerted about, in Spanish. */
export const alerts: TextsLike<typeof en.alerts> = {
  "payoutsToApprove.title": "Hay pagos a afiliados que esperan su aprobación",
  "payoutsToApprove.text": "Listos en Afiliados: {count}",
  "payoutFailed.title": "Ha fallado un pago a un afiliado",
  "payoutFailed.text": "{id}: {reason}. Sus comisiones irán en el próximo pago",
  "affiliateErasure.title": "Un afiliado ha pedido que se eliminen sus datos",
  "affiliateErasure.text": "Pague el saldo y después cierre y anonimice al afiliado",
};

/** The emails, before an operator changes them, in Spanish. */
export const emails: TextsLike<typeof en.emails> = {
  affiliate_sign_in: {
    subject: "Tu enlace para entrar en el área de afiliados",
    text: [
      "Abre este enlace para ver tus comisiones en {store_name}. Funciona una sola vez, durante {valid_minutes} minutos.",
      "Si no lo has pedido, ignora este correo.",
    ],
    action: "Iniciar sesión",
  },
  affiliate_payout_method_missing: {
    subject: "Dinos cómo pagarte tus comisiones",
    text: [
      "Hola, {first_name}:",
      "Tienes comisiones pendientes de cobro, pero no sabemos dónde enviarlas. Elige cómo quieres recibirlas; guardamos tu saldo hasta entonces.",
    ],
    action: "Elegir cómo cobrar",
  },
  affiliate_payout_method_changed: {
    subject: "Ha cambiado la forma en que recibes tus pagos",
    text: [
      "Hola, {first_name}:",
      "A partir de ahora recibes tus comisiones a través de {provider}. Si no has hecho este cambio, escribe de inmediato a {support_email}.",
    ],
  },
};

/** What the store adds to its own pages, once the module is on, in Spanish. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Afiliación**: el afiliado que te ha enviado (\`moduler_ref\`, {{affiliates.attributionWindowDays}} días). Un afiliado que inicia sesión recibe además la cookie de su sesión (\`moduler_affiliate\`, {{affiliates.sessionDays}} días), que no necesita consentimiento.`,
};

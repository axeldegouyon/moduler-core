import type { TextsLike } from "@moduler/contracts";
import type { alerts as en } from "../en/alerts.js";

/** What the operators are alerted about, in Spanish. */
export const alerts: TextsLike<typeof en> = {
  "eventsLost.title": "Hay eventos sin entregar",
  "eventsLost.text": "A {sink}, tras 24 horas de intentos: {count}. El primero es {first}",
  "webhookDisabled.title": "Se ha desactivado un webhook",
  "webhookDisabled.text": "El destino {id} ha fallado demasiadas veces seguidas",
  "paymentFailed.title": "No se ha podido cobrar un pedido",
  "paymentFailed.text": "Pedido {number}: compruebe el pago y después cobre o cancele el pedido",
  "refundFailed.title": "No se pudo enviar un reembolso",
  "refundFailed.text":
    "Pedido {number}, {amount}: {reason}. Envíelo desde la página del proveedor de pago",
  "withdrawalToSettle.title": "Un desistimiento necesita su intervención",
  "withdrawalToSettle.text":
    "Pedido {number}: tramite el desistimiento y reembólselo en un plazo de 14 días",
  "invoiceNotIssued.title": "No se pudo emitir una factura",
  "invoiceNotIssued.text":
    "Pedido {number}: falta su factura o una rectificativa. El registro del servidor dice por qué",
  "disputeOpened.title": "Un cliente disputa un pago",
  "disputeOpened.text":
    "Pedido {number}, {amount} (referencia {reference}): responda antes del {date} o el dinero se perderá",
  "disputeDue.title": "El plazo de una disputa está cerca",
  "disputeDue.text":
    "Pedido {number}, {amount} (referencia {reference}): nadie ha respondido aún y el plazo termina el {date}",
  "disputeWon.title": "Se ganó una disputa",
  "disputeWon.text": "Pedido {number}: la tienda conserva {amount} (referencia {reference})",
  "disputeLost.title": "Se perdió una disputa",
  "disputeLost.text":
    "Pedido {number}: {amount} devueltos al cliente (referencia {reference}). Rectifique la factura si su contable lo pide",
  "moduleUpdateFailed.title": "Una actualización automática falló",
  "moduleUpdateFailed.text": "La tienda funciona con su versión anterior. {names}: {reason}",
};

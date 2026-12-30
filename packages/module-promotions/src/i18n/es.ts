import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "code.PERCENT": "Un porcentaje",
  "code.FIXED": "Un importe fijo",
  "code.ITEMS": "Los productos",
  "code.SHIPPING": "El envío",
  "menu.promotions": "Promociones y códigos",

  "promotions.intro": "Un descuento en la cesta, automático o con un código.",
  "promotions.search": "Nombre o código",
  "promotions.none": "No hay promociones.",
  "promotions.create": "Añadir una promoción",
  "promotions.created": "Promoción añadida",
  "promotions.saved": "Promoción guardada",
  "promotions.code": "Código",
  "promotions.codeHint":
    "Lo que escribe el cliente. No hace falta si el descuento es automático; podrá añadir más.",
  "promotions.automatic": "Automática",
  "promotions.codeCount": "{count} códigos",
  "promotions.discount": "Descuento",
  "promotions.onShipping": "{amount} en el envío",
  "promotions.used": "Usos",
  "promotions.kind": "Tipo de descuento",
  "promotions.percent": "Porcentaje",
  "promotions.appliesTo": "Se descuenta de",
  "promotions.isAutomatic": "Sin código",
  "promotions.isAutomaticHint": "La recibe cada cesta que cumple las condiciones.",
  "promotions.minimum": "A partir de un importe de",
  "promotions.minimumCurrency": "Moneda de ese importe",
  "promotions.limit": "Cuántas veces",
  "promotions.limitHint": "Para todos los clientes juntos. Si queda vacío, no hay límite.",
  "promotions.targets": "Productos",
  "promotions.targetsHint": "Elija categorías o productos. Sin ninguno, cuenta toda la tienda.",
  "promotions.addProduct": "Añadir un producto",
  "promotions.targetCount": "Categorías y productos: {count}",
  "promotions.allStore": "Toda la tienda",
  "promotions.delete": "¿Eliminar esta promoción?",
  "promotions.deleteText": "Sus códigos dejan de funcionar. Los pedidos que la usaron no cambian.",
  "promotions.deleted": "Promoción eliminada",
  "promotions.codes": "Códigos",
  "promotions.noCode": "Todavía no hay códigos.",
  "promotions.searchCode": "Código o correo",
  "promotions.addCode": "Añadir un código",
  "promotions.codeAdded": "Código añadido",
  "promotions.addCoupon": "Código para una persona",
  "promotions.couponText":
    "Funciona una sola vez, para una sola dirección de correo: para compensar un problema, por ejemplo.",
  "promotions.newCoupon": "El código nuevo es:",
  "promotions.days": "Validez (días)",
  "promotions.for": "Para",
  "promotions.deleteCode": "¿Eliminar el código {code}?",
  "promotions.deleteCodeText": "Los clientes ya no pueden usarlo.",
  "promotions.codeDeleted": "Código eliminado",
  "setting.cartAbandonedOffer": "Promoción copiada para un carrito abandonado",
  "setting.customerInactiveOffer": "Promoción copiada para un cliente inactivo",
  "setting.offerDays": "Días de validez del código de un recordatorio",
  "setting.keepCodesDays": "Códigos caducados (días)",
};

/** What the operators are alerted about, in Spanish. */
export const alerts: TextsLike<typeof en.alerts> = {
  "reminderWithoutCode.title": "Se ha enviado un recordatorio sin su código",
  "reminderWithoutCode.text": "Promoción {code}: {error}",
};

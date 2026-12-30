import type { TextsLike } from "@moduler/contracts";
import type { emails as en } from "../en/emails.js";

/** The default emails in Spanish. */
export const emails: TextsLike<typeof en> = {
  order_placed: {
    subject: "Tu pedido {order_number} está confirmado",
    text: [
      "Hola, {first_name}:",
      "Gracias por tu pedido {order_number}. El importe total es de {total_text}.",
      "Te escribiremos de nuevo cuando lo enviemos.",
    ],
    action: "Seguir mi pedido",
  },
  order_preparing: {
    subject: "Estamos preparando tu pedido {order_number}",
    text: ["Hola, {first_name}:", "Estamos preparando tu pedido {order_number}."],
    action: "Seguir mi pedido",
  },
  order_shipped: {
    subject: "Tu pedido {order_number} está en camino",
    text: ["Hola, {first_name}:", "Tu pedido {order_number} ha salido de nuestro almacén."],
    action: "Seguir mi pedido",
  },
  order_delivered: {
    subject: "Tu pedido {order_number} se ha entregado",
    text: [
      "Hola, {first_name}:",
      "Tu pedido {order_number} se ha entregado. Si hay algún problema, responde a este correo.",
    ],
    action: "Ver mi pedido",
  },
  order_cancelled: {
    subject: "Tu pedido {order_number} se ha cancelado",
    text: [
      "Hola, {first_name}:",
      "Tu pedido {order_number} se ha cancelado. Si ya lo habías pagado, te devolvemos el dinero por la misma forma de pago.",
    ],
    action: "Ver mi pedido",
  },
  order_refunded: {
    subject: "Reembolso de tu pedido {order_number}",
    text: [
      "Hola, {first_name}:",
      "Te hemos reembolsado {refunded_text} por la misma forma de pago. Tu banco puede tardar unos días en mostrarlo.",
    ],
    action: "Ver mi pedido",
  },
  withdrawal_acknowledged: {
    subject: "Hemos recibido tu desistimiento del pedido {order_number}",
    text: [
      "Hola, {withdrawn_by}:",
      "El {withdrawn_at} nos comunicaste que desistes del pedido {order_number}, para los artículos indicados más abajo.",
      "{return_instructions}",
      "Te haremos el reembolso en un plazo de 14 días. Podemos retenerlo hasta recibir los artículos o una prueba de que los has enviado.",
    ],
    action: "Ver mi pedido",
  },
  privacy_confirm: {
    subject: "Confirma tu solicitud sobre tus datos personales",
    text: [
      "Hemos recibido una solicitud sobre los datos personales asociados a esta dirección de correo.",
      "Para confirmarla, abre el enlace de abajo. Si no has pedido nada, ignora este correo.",
    ],
    action: "Confirmar mi solicitud",
  },
  customer_sign_in: {
    subject: "Tu enlace para iniciar sesión",
    text: [
      "Abre este enlace para iniciar sesión en {store_name}. Funciona una sola vez, durante {valid_minutes} minutos.",
      "Si no lo has pedido, ignora este correo.",
    ],
    action: "Iniciar sesión",
  },
  contact_message: {
    subject: "Mensaje de {name}",
    text: ["{name} ({reply_to}) ha escrito desde el formulario de contacto:", "{message}"],
  },
  operator_alert: { subject: "{title}", text: ["{title}", "{description}"] },
  operator_password_reset: {
    subject: "Elija una nueva contraseña para la administración",
    text: [
      "Abra este enlace para elegir una nueva contraseña para la administración de {store_name}.",
      "Si no lo ha pedido, ignore este correo: su contraseña no cambia.",
    ],
    action: "Elegir una contraseña",
  },
  operator_invite: {
    subject: "Invitación a la administración de {store_name}",
    text: [
      "Abra este enlace para crear su cuenta en la administración de {store_name}. Es válido durante 24 horas.",
      "Si no conoce esta tienda, ignore este correo.",
    ],
    action: "Crear mi cuenta",
  },
};

/** What is written around the emails. */
export const labels = { withdraw: "Desistir del contrato aquí" };

import type { TextsLike } from "@moduler/contracts";
import type { pages as en } from "../en/pages.js";

/** The sample pages in Spanish. */
export const pages: TextsLike<typeof en> = {
  terms: {
    title: "Condiciones de venta",
    description: "Las condiciones que se aplican a todos los pedidos.",
    content: `Estas condiciones se aplican a todos los pedidos hechos en este sitio web. **Este es un texto de ejemplo: encarga el tuyo a un abogado o pídele que lo revise.**

## Vendedor

Los datos del vendedor están en el [aviso legal](/legal-notice).

## Precios y pago

Los precios están en euros e incluyen el IVA. El total, con el envío incluido, se muestra antes de pagar.

## Entrega

Los plazos y los precios de entrega están en la [página de envíos](/shipping).

## Derecho de desistimiento

Puedes desistir del contrato en el plazo indicado en la [página de devoluciones](/returns), sin dar ningún motivo, [en línea](/withdrawal).

## Garantía legal

Tienes la garantía legal de conformidad durante el plazo que fija la ley de tu país: tres años desde la entrega en España y dos años como mínimo en la Unión Europea.

## Reclamaciones

Escríbenos primero desde la [página de contacto](/contact). También puedes acudir a la entidad de resolución de litigios indicada en el aviso legal.`,
  },
  privacy: {
    title: "Política de privacidad",
    description: "Qué hacemos con tus datos personales.",
    content: `**Este es un texto de ejemplo: complétalo con tus propios tratamientos.**

## Qué datos recogemos

Para entregar un pedido necesitamos tu nombre, dirección, correo electrónico y teléfono. Damos tu dirección a quienes preparan y entregan el pedido, y nada más.

## Para qué y durante cuánto tiempo

- Pedidos: para cumplir el contrato y, después, durante el tiempo que exige la ley contable.
- Correos con ofertas: solo con tu consentimiento, hasta que lo retires.
- Medición y publicidad: solo con tu consentimiento. Consulta la [política de cookies](/cookies).

## Tus derechos

Puedes [recibir una copia de tus datos o pedir que los eliminemos](/privacy-request) en cualquier momento. También puedes reclamar ante la Agencia Española de Protección de Datos o la autoridad de tu país.`,
  },
  shipping: {
    title: "Envíos",
    description: "Plazos, precios y países de entrega.",
    content: `Enviamos a Francia, Bélgica, Alemania, España, Italia y los Países Bajos.

Las fechas y el precio exactos para tu país están en la página de cada producto y al tramitar el pedido. Recibes un correo en cada etapa y puedes [seguir tu pedido](/order-status) en cualquier momento.`,
  },
  returns: {
    title: "Devoluciones y reembolsos",
    description: "Cómo devolver un producto y cuándo recibes el reembolso.",
    content: `Tienes {{returns.windowDays}} días desde la entrega para cambiar de opinión.

1. Abre la [página de desistimiento](/withdrawal) y elige los artículos.
2. Sigue las instrucciones que te enviamos por correo electrónico.
3. Te hacemos el reembolso en un plazo de 14 días, con la misma forma de pago.

Si el producto ha llegado dañado, [escríbenos](/contact) con una foto: nosotros nos ocupamos de la devolución.`,
  },
  "legal-notice": {
    title: "Aviso legal",
    description: "Quién gestiona este sitio web.",
    content: `**Este es un texto de ejemplo: sustitúyelo por los datos de tu empresa.**

- Titular: {{identity.legalEntity.name}}, {{identity.legalEntity.address}}
- Número de registro: {{identity.legalEntity.registrationNumber}}
- NIF-IVA: {{identity.legalEntity.vatNumber}}
- Responsable de la publicación: por completar
- Alojamiento web: nombre, dirección y teléfono por completar
- Entidad de resolución alternativa de litigios de consumo: nombre y sitio web por completar`,
  },
  contact: {
    title: "Contacto",
    description: "Pregúntanos lo que quieras sobre un producto o un pedido.",
    content: `Respondemos en un día laborable. Si se trata de un pedido, [su página de seguimiento](/order-status) es la forma más rápida de saber dónde está.`,
  },
  cookies: {
    title: "Política de cookies",
    description: "Las cookies y los rastreadores que usa este sitio web.",
    content: `## Necesarias para que la tienda funcione

Estas cookies conservan tu carrito, tu sesión, tu idioma y tu elección de privacidad. No necesitan consentimiento.

| Cookie | Uso | Duración |
| --- | --- | --- |
| \`moduler_cart\` | Tu carrito | 30 días |
| \`moduler_customer\` | Tu sesión | {{security.customerSessionDays}} días |
| \`moduler_order\` | La confirmación de tu último pedido | 1 día |
| \`moduler_code\` | Un código a la espera de tu primer producto | 1 día |
| \`moduler_locale\` | El idioma que has elegido | 1 año |
| \`moduler_consent\` | Tu elección de privacidad | {{consent.validDays}} días |
| \`moduler_capture\` | No volver a pedirte el correo electrónico | {{lifecycle.emailFormRepeatDays}} días |

## Solo con tu consentimiento

Puedes cambiar tu elección en cualquier momento con el botón «Opciones de privacidad», al final de cada página.`,
  },
  about: {
    title: "Sobre nosotros",
    description: "Quiénes somos y cómo elegimos nuestros productos.",
    content: `Somos un equipo pequeño al que le gustan los objetos sencillos. Probamos cada uno en casa antes de venderlo.

{{products:tableware}}`,
  },
};

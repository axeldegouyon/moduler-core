import type { SamplePages } from "../../pages.js";

/** The sample pages in Spanish. */
export const es: SamplePages = {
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

## Suscripciones

Esta sección se aplica a los productos que se venden por suscripción.

- **Pedido.** Eliges cada cuánto se entrega un producto entre las frecuencias de su página. Antes de pagar ves el precio, la frecuencia y el total de las próximas entregas, y aceptas los pagos automáticos.
- **Pago.** La primera entrega se paga con tu pedido. Cada una de las siguientes se cobra en tu tarjeta guardada en su fecha. Te indicamos el importe y la fecha por correo electrónico al menos {{subscriptions.noticeDays}} días antes. Nunca cobramos un importe mayor sin haberte avisado.
- **Cambios.** En tu [cuenta](/account), o con el enlace de nuestros correos, puedes omitir una entrega o cancelar. En tu cuenta también puedes pausar la suscripción o cambiar la frecuencia, la cantidad, la dirección o la tarjeta.
- **Duración.** La suscripción no tiene un periodo mínimo. Puedes cancelarla en línea en cualquier momento y sin coste: después no se cobra nada más.
- **Pago rechazado.** Hacemos {{subscriptions.retry.attempts}} intentos en {{subscriptions.retry.overDays}} días y después la suscripción se pausa. No se envía nada sin pago.
- **Producto no disponible.** La entrega se aplaza {{subscriptions.postponeDays}} días y mientras tanto no se cobra nada.
- **Fin de una oferta.** Cuando dejamos de ofrecer un producto por suscripción, o con tu frecuencia, recibes una entrega más y después tu suscripción termina automáticamente. Te avisamos por correo electrónico. Puedes conservarla eligiendo otra frecuencia, si el producto aún tiene alguna.
- **Desistimiento.** El derecho de desistimiento se aplica a tu suscripción y a los productos que recibes, como se explica más arriba.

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
| \`moduler_customer\`, \`moduler_affiliate\` | Tu sesión | {{security.customerSessionDays}} días para un cliente, {{security.affiliateSessionDays}} para un afiliado |
| \`moduler_order\` | La confirmación de tu último pedido | 1 día |
| \`moduler_code\` | Un código a la espera de tu primer producto | 1 día |
| \`moduler_locale\` | El idioma que has elegido | 1 año |
| \`moduler_consent\` | Tu elección de privacidad | {{consent.validDays}} días |
| \`moduler_capture\` | No volver a pedirte el correo electrónico | {{lifecycle.emailFormRepeatDays}} días |

También contamos las visitas con una herramienta que no usa cookies y no te reconoce.

## Solo con tu consentimiento

- **Estadísticas**: grabaciones de cómo se usan las páginas, sin lo que escribes.
- **Marketing**: el píxel de Meta (\`_fbp\`, 3 meses), Google Ads (\`_gcl_au\`, 3 meses) y el afiliado que te ha enviado (\`moduler_ref\`, {{affiliates.attributionWindowDays}} días).

Puedes cambiar tu elección en cualquier momento con el botón «Opciones de privacidad», al final de cada página.`,
  },
  about: {
    title: "Sobre nosotros",
    description: "Quiénes somos y cómo elegimos nuestros productos.",
    content: `Somos un equipo pequeño al que le gustan los objetos sencillos. Probamos cada uno en casa antes de venderlo.

{{products:tableware}}`,
  },
};

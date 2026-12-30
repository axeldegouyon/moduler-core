import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in Spanish. */
export const admin: TextsLike<typeof en.admin> = {
  "menu.reviews": "Reseñas",

  "reviews.rules":
    "Publique las reseñas sinceras, sea cual sea la nota. Rechace solo lo que incumpla las normas publicadas: insultos, datos personales, spam o una reseña de otra cosa.",
  "reviews.none": "No hay reseñas aquí.",
  "reviews.rating": "Nota",
  "reviews.review": "Reseña",
  "reviews.photos": "Fotos",
  "reviews.photo": "Enviada por el cliente",
  "reviews.publish": "Publicar",
  "reviews.published": "Reseña publicada",
  "reviews.reject": "Rechazar",
  "reviews.rejected": "Reseña rechazada",
  "reviews.deleteTitle": "¿Eliminar esta reseña?",
  "reviews.deleteText": "La reseña y sus fotos se eliminan definitivamente.",
  "reviews.deleted": "Reseña eliminada",
  "setting.askAfterDays": "Días entre la entrega y el correo que pide una opinión",
  "setting.linkDays": "Días durante los que funciona el enlace de ese correo",
};

/** What the shop shows, in Spanish. */
export const shop: TextsLike<typeof en.shop> = {
  "reviews.title": "Opiniones de clientes",
  "reviews.count": { by: "count", one: "{count} opinión", other: "{count} opiniones" },
  "reviews.rating": "{rating} de 5",
  "reviews.none": "Todavía no hay opiniones.",
  "reviews.more": "Ver más opiniones",
  "reviews.photo": "Foto de {name}",
  "reviews.verified": "Solo pueden opinar los clientes que han recibido el producto.",
  "reviews.formTitle": "Cuéntanos tu experiencia",
  "reviews.yourRating": "Tu puntuación",
  "reviews.yourTitle": "Título",
  "reviews.yourReview": "Tu opinión",
  "reviews.displayName": "Nombre que aparece con tu opinión",
  "reviews.photos": "Fotos (3 como máximo)",
  "reviews.consent": "Acepto que mi opinión, mi nombre y mis fotos se publiquen en este sitio web.",
  "reviews.send": "Enviar mi opinión",
  "reviews.sent":
    "Gracias. Publicaremos tu opinión cuando hayamos comprobado que cumple nuestras normas.",
  "reviews.invalid": "Este enlace ha caducado o ya se ha usado.",
  "reviews.tooManyPhotos": "Elige 3 fotos como máximo, de 5 MB cada una.",
};

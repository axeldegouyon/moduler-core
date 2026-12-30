import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "menu.reviews": "Avis",

  "reviews.rules":
    "Publiez les avis sincères, quelle que soit la note. Ne refusez que ce qui enfreint les règles publiées : insultes, données personnelles, spam ou avis sur autre chose.",
  "reviews.none": "Aucun avis ici.",
  "reviews.rating": "Note",
  "reviews.review": "Avis",
  "reviews.photos": "Photos",
  "reviews.photo": "Envoyée par le client",
  "reviews.publish": "Publier",
  "reviews.published": "Avis publié",
  "reviews.reject": "Refuser",
  "reviews.rejected": "Avis refusé",
  "reviews.deleteTitle": "Supprimer cet avis ?",
  "reviews.deleteText": "L’avis et ses photos sont supprimés définitivement.",
  "reviews.deleted": "Avis supprimé",
  "setting.askAfterDays": "Jours entre la livraison et l’e-mail qui demande un avis",
  "setting.linkDays": "Jours pendant lesquels le lien de cet e-mail fonctionne",
};

/** What the shop shows, in French. */
export const shop: TextsLike<typeof en.shop> = {
  "reviews.title": "Avis clients",
  "reviews.count": "{count} avis",
  "reviews.rating": "{rating} sur 5",
  "reviews.none": "Aucun avis pour le moment.",
  "reviews.more": "Voir plus d’avis",
  "reviews.photo": "Photo de {name}",
  "reviews.verified": "Seuls les clients ayant reçu le produit peuvent donner leur avis.",
  "reviews.formTitle": "Partagez votre expérience",
  "reviews.yourRating": "Votre note",
  "reviews.yourTitle": "Titre",
  "reviews.yourReview": "Votre avis",
  "reviews.displayName": "Nom affiché avec votre avis",
  "reviews.photos": "Photos (3 maximum)",
  "reviews.consent": "J’accepte que mon avis, mon nom et mes photos soient publiés sur ce site.",
  "reviews.send": "Envoyer mon avis",
  "reviews.sent": "Merci. Votre avis sera publié après vérification du respect de nos règles.",
  "reviews.invalid": "Ce lien a expiré ou a déjà été utilisé.",
  "reviews.tooManyPhotos": "Choisissez 3 photos au maximum, de 5 Mo chacune.",
};

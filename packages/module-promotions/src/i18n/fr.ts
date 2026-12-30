import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "code.PERCENT": "Un pourcentage",
  "code.FIXED": "Un montant fixe",
  "code.ITEMS": "Les produits",
  "code.SHIPPING": "La livraison",
  "menu.promotions": "Promotions et codes",

  "promotions.intro": "Une réduction dans le panier, automatique ou avec un code.",
  "promotions.search": "Nom ou code",
  "promotions.none": "Aucune promotion.",
  "promotions.create": "Ajouter une promotion",
  "promotions.created": "Promotion ajoutée",
  "promotions.saved": "Promotion enregistrée",
  "promotions.code": "Code",
  "promotions.codeHint":
    "Ce que le client saisit. Inutile si la réduction est automatique ; vous pourrez en ajouter d’autres.",
  "promotions.automatic": "Automatique",
  "promotions.codeCount": "{count} codes",
  "promotions.discount": "Réduction",
  "promotions.onShipping": "{amount} sur la livraison",
  "promotions.used": "Utilisations",
  "promotions.kind": "Type de réduction",
  "promotions.percent": "Pourcentage",
  "promotions.appliesTo": "Déduite de",
  "promotions.isAutomatic": "Sans code",
  "promotions.isAutomaticHint": "Chaque panier qui remplit les conditions en profite.",
  "promotions.minimum": "À partir d’un montant de",
  "promotions.minimumCurrency": "Devise de ce montant",
  "promotions.limit": "Combien de fois",
  "promotions.limitHint": "Pour tous les clients réunis. Vide, il n’y a pas de limite.",
  "promotions.targets": "Produits",
  "promotions.targetsHint":
    "Choisissez des catégories ou des produits. Sans choix, toute la boutique compte.",
  "promotions.addProduct": "Ajouter un produit",
  "promotions.targetCount": "Catégories et produits : {count}",
  "promotions.allStore": "Toute la boutique",
  "promotions.delete": "Supprimer cette promotion ?",
  "promotions.deleteText":
    "Ses codes ne fonctionnent plus. Les commandes qui l’ont utilisée ne changent pas.",
  "promotions.deleted": "Promotion supprimée",
  "promotions.codes": "Codes",
  "promotions.noCode": "Aucun code pour le moment.",
  "promotions.searchCode": "Code ou e-mail",
  "promotions.addCode": "Ajouter un code",
  "promotions.codeAdded": "Code ajouté",
  "promotions.addCoupon": "Code pour une personne",
  "promotions.couponText":
    "Il fonctionne une seule fois, pour une seule adresse e-mail : pour réparer un problème, par exemple.",
  "promotions.newCoupon": "Le nouveau code est :",
  "promotions.days": "Validité (jours)",
  "promotions.for": "Pour",
  "promotions.deleteCode": "Supprimer le code {code} ?",
  "promotions.deleteCodeText": "Les clients ne peuvent plus l’utiliser.",
  "promotions.codeDeleted": "Code supprimé",
  "setting.cartAbandonedOffer": "Promotion copiée pour un panier abandonné",
  "setting.customerInactiveOffer": "Promotion copiée pour un client inactif",
  "setting.offerDays": "Jours de validité du code d’une relance",
  "setting.keepCodesDays": "Codes expirés (jours)",
};

/** What the operators are alerted about, in French. */
export const alerts: TextsLike<typeof en.alerts> = {
  "reminderWithoutCode.title": "Une relance est partie sans son code",
  "reminderWithoutCode.text": "Promotion {code} : {error}",
};

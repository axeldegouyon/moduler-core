import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "code.POSTPONED": "Reporté",
  "code.SKIPPED": "Sauté",
  "code.SUBSCRIPTION": "Un abonnement",
  "menu.subscriptions": "Abonnements",

  "productSubscription.title": "Abonnement",
  "productSubscription.none": "Vendu à l’unité seulement.",
  "productSubscription.disabled":
    "Les abonnements sont désactivés dans cette boutique : activez-les dans les réglages.",
  "productSubscription.intervals": "Fréquences en jours",
  "productSubscription.intervalsHint":
    "Séparez-les par des virgules, par exemple 14, 30, 45. Chacune doit dépasser le préavis avant un débit ({days} jours).",

  "subscriptions.none": "Aucun abonnement ici.",
  "subscriptions.customer": "Client",
  "subscriptions.every": "Fréquence",
  "subscriptions.days": { by: "days", one: "Tous les jours", other: "Tous les {days} jours" },
  "subscriptions.next": "Prochain débit",
  "subscriptions.last": "Dernière livraison",
  "subscriptions.renewals": "Renouvellements",
  "subscriptions.cancel": "Résilier l’abonnement",
  "subscriptions.cancelTitle": "Résilier cet abonnement ?",
  "subscriptions.cancelText": "Aucun autre paiement n’est prélevé, et le client reçoit un e-mail.",
  "subscriptions.cancelled": "Abonnement résilié",
  "email.subscription_renewal_notice": "Prochaine livraison",
  "email.subscription_last_delivery": "Dernière livraison",
  "email.subscription_payment_failed": "Paiement refusé",
  "email.subscription_paused": "Abonnement en pause",
  "email.subscription_postponed": "Livraison reportée",
  "email.subscription_cancelled": "Abonnement résilié",
  "email.subscription_unavailable": "Produit retiré",
  "emailValue.renewal_on": "Date du prochain paiement",
  "emailValue.amount_text": "Montant débité",
  "setting.discountPercent": "Remise (%)",
  "setting.noticeDays": "Jours entre l’annonce et le prélèvement",
  "setting.postponeDays": "Jours d’attente d’une livraison en rupture de stock",
  "setting.retryAttempts": "Tentatives de paiement",
  "setting.retryDays": "Jours sur lesquels le paiement est retenté",
  "setting.mandateVersion": "Version du texte d’accord",
  "setting.linkDays": "Abonnement (jours)",
  "emailGroup.subscriptions": "Abonnements",
  "productSubscription.subscribers": "Abonnements",
  "off.title": "Désactiver les abonnements ?",
  "off.text":
    "Personne n’est débité et rien n’est renouvelé tant qu’ils sont désactivés. Ils reprennent une fois réactivés.",
};

/** What the shop shows, in French. */
export const shop: TextsLike<typeof en.shop> = {
  "subscription.next": "Prochain débit le {date} : {amount}",
  "subscription.last":
    "C’est la dernière livraison : nous ne proposons plus cet abonnement à cette fréquence.",
  "subscription.keep": "Choisissez une autre fréquence pour le garder.",
  "subscription.every": "Tous les",
  "subscription.days": { by: "days", one: "jour", other: "{days} jours" },
  "subscription.skip": "Sauter la prochaine livraison",
  "subscription.pause": "Suspendre",
  "subscription.resume": "Reprendre",
  "subscription.cancel": "Résilier mon abonnement",
  "subscription.cancelConfirm": "Oui, résilier",
  "subscription.ACTIVE": "Actif",
  "subscription.PAUSED": "Suspendu",
  "subscription.CANCELLED": "Résilié",
  "subscription.pay": "Payer maintenant",
  "subscription.paid": "Paiement reçu. Merci.",
  "subscription.manage": "Changer ma carte, mon adresse ou la quantité",
  "subscription.invalid": "Ce lien a expiré. Connectez-vous pour gérer votre abonnement.",
  "subscription.address": "Livrer à",
  "subscription.card": "Payer avec",
  "subscription.saved": "Votre abonnement est à jour.",
  "subscribe.once": "Achat unique",
  "subscribe.title": "S’abonner",
  "subscribe.save": "S’abonner et économiser {percent} %",
  "subscribe.every": { by: "days", one: "Tous les jours", other: "Tous les {days} jours" },
  "subscribe.info": {
    by: "days",
    one: "{price}, débités chaque jour. Reportez, suspendez ou résiliez en ligne à tout moment.",
    other:
      "{price}, débités tous les {days} jours. Reportez, suspendez ou résiliez en ligne à tout moment.",
  },
  "subscribe.signIn": "Connectez-vous pour vous abonner",
  "subscription.each": {
    by: "days",
    one: "Abonnement, tous les jours",
    other: "Abonnement, tous les {days} jours",
  },
  "subscribe.agreement": {
    by: "days",
    one: "J’autorise {store} à débiter cette carte de {amount} chaque jour, jusqu’à ce que je résilie en ligne. Le prochain débit aura lieu le {date}.",
    other:
      "J’autorise {store} à débiter cette carte de {amount} tous les {days} jours, jusqu’à ce que je résilie en ligne. Le prochain débit aura lieu le {date}.",
  },
  "subscribe.agreementNeeded": "Acceptez les débits automatiques pour vous abonner.",
  "subscription.title": "Vos abonnements",
  "subscription.none": "Aucun abonnement.",
};

/** What the operators are alerted about, in French. */
export const alerts: TextsLike<typeof en.alerts> = {
  "renewalPostponed.title": "Un renouvellement d’abonnement a été reporté",
  "renewalPostponed.text": "{id} au {date} : {error}",
};

/** The emails, before an operator changes them, in French. */
export const emails: TextsLike<typeof en.emails> = {
  subscription_renewal_notice: {
    subject: "Votre prochaine livraison le {renewal_on}",
    text: [
      "Bonjour {first_name},",
      "Le {renewal_on}, nous débiterons {amount_text} de votre carte enregistrée et enverrons les articles ci-dessous.",
      "D’ici là, vous pouvez sauter cette livraison, modifier votre abonnement ou le résilier.",
    ],
    action: "Gérer mon abonnement",
  },
  subscription_last_delivery: {
    subject: "Votre dernière livraison le {renewal_on}",
    text: [
      "Bonjour {first_name},",
      "Le {renewal_on}, nous débiterons {amount_text} de votre carte enregistrée et enverrons les articles ci-dessous.",
      "C’est la dernière livraison de votre abonnement, car nous ne le proposons plus à cette fréquence. Il prendra ensuite fin automatiquement, et plus rien ne sera débité.",
      "D’ici là, vous pouvez le résilier, ou le garder en choisissant une autre fréquence si le produit en propose encore une.",
    ],
    action: "Gérer mon abonnement",
  },
  subscription_payment_failed: {
    subject: "Votre paiement n’a pas abouti",
    text: [
      "Bonjour {first_name},",
      "Nous n’avons pas pu débiter {amount_text} pour votre abonnement. Confirmez le paiement ou changez de carte ; nous réessaierons dans quelques jours.",
    ],
    action: "Payer ou changer de carte",
  },
  subscription_paused: {
    subject: "Votre abonnement est en pause",
    text: [
      "Bonjour {first_name},",
      "Nous n’avons pas pu débiter votre carte après plusieurs essais, votre abonnement est donc en pause. Rien n’est prélevé ni envoyé tant que vous ne le reprenez pas.",
    ],
    action: "Reprendre mon abonnement",
  },
  subscription_postponed: {
    subject: "Votre prochaine livraison est reportée",
    text: [
      "Bonjour {first_name},",
      "Nous ne pouvons pas envoyer votre prochaine livraison pour le moment, rien n’a donc été prélevé. Nous réessaierons le {renewal_on}.",
    ],
    action: "Gérer mon abonnement",
  },
  subscription_cancelled: {
    subject: "Votre abonnement est résilié",
    text: [
      "Bonjour {first_name},",
      "Votre abonnement est résilié. Aucun autre paiement ne sera prélevé.",
    ],
    action: "Voir mon abonnement",
  },
  subscription_unavailable: {
    subject: "Votre abonnement a pris fin",
    text: [
      "Bonjour {first_name},",
      "Nous ne vendons plus le produit ci-dessous : votre abonnement a donc pris fin. Aucun autre paiement ne sera prélevé.",
    ],
    action: "Voir mon abonnement",
  },
};

/** What the store adds to its own pages, once the module is on, in French. */
export const pages: TextsLike<typeof en.pages> = {
  terms: `## Abonnements

Cette partie s’applique aux produits vendus par abonnement.

- **Commande.** Vous choisissez la fréquence de livraison d’un produit parmi celles de sa page. Avant de payer, vous voyez le prix, la fréquence et le total des prochaines livraisons, et vous acceptez les paiements automatiques.
- **Paiement.** La première livraison est payée avec votre commande. Chacune des suivantes est débitée de votre carte enregistrée à sa date. Nous vous indiquons le montant et la date par e-mail au moins {{subscriptions.noticeDays}} jours avant. Un montant plus élevé n’est jamais débité sans vous avoir prévenu.
- **Modifications.** Dans votre [compte](/account), ou avec le lien de nos e-mails, vous pouvez sauter une livraison ou résilier. Dans votre compte, vous pouvez aussi suspendre l’abonnement, ou changer sa fréquence, la quantité, l’adresse ou la carte.
- **Durée.** L’abonnement est sans durée minimale. Vous pouvez le résilier en ligne à tout moment et sans frais : plus rien n’est débité ensuite.
- **Paiement refusé.** Nous faisons {{subscriptions.retryAttempts}} tentatives en {{subscriptions.retryDays}} jours, puis l’abonnement est suspendu. Rien n’est envoyé sans paiement.
- **Produit indisponible.** La livraison est reportée de {{subscriptions.postponeDays}} jours, et rien n’est débité entre-temps.
- **Fin d’une offre.** Quand nous cessons de proposer un produit par abonnement, ou à votre fréquence, vous recevez encore une livraison, puis votre abonnement prend fin automatiquement. Nous vous prévenons par e-mail. Vous pouvez le garder en choisissant une autre fréquence, si le produit en propose encore une.
- **Rétractation.** Le droit de rétractation s’applique à votre abonnement et aux produits que vous recevez, comme indiqué ci-dessus.`,
};

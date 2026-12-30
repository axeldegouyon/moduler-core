import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "code.affiliate": "Affilié",
  "code.weekly": "Chaque semaine",
  "code.monthly": "Chaque mois",
  "menu.affiliates": "Affiliés",

  "affiliates.intro":
    "Une commission est approuvée une fois le délai de retour de sa commande terminé.",
  "affiliates.add": "Ajouter un affilié",
  "affiliates.added": "Affilié ajouté",
  "affiliates.saved": "Affilié enregistré",
  "affiliates.none": "Aucun affilié pour le moment.",
  "affiliates.affiliate": "Affilié",
  "affiliates.handle": "Identifiant",
  "affiliates.handleHint": "Utilisé dans le lien : minuscules, chiffres et traits d’union.",
  "affiliates.percent": "Commission (%)",
  "affiliates.percentHint":
    "S’applique aux prochaines commandes. Vide : le taux par défaut de la boutique.",
  "affiliates.codes": "Codes",
  "affiliates.codesHint": "Codes de promotions existantes, séparés par des virgules.",
  "affiliates.rate": "Taux",
  "affiliates.owed": "Dû",
  "affiliates.paidBy": "Versé par",
  "affiliates.notChosen": "Pas encore choisi",
  "affiliates.people": "Personnes et codes",

  "commissions.title": "Commissions",
  "commissions.month": "Mois",
  "commissions.mark": {
    by: "count",
    one: "Marquer {count} comme payée",
    other: "Marquer {count} comme payées",
  },
  "commissions.markTitle": "Enregistrer un paiement fait en dehors de la boutique",
  "commissions.markText": "L’affilié voit ces commissions comme payées.",
  "commissions.paymentRef": "Référence du paiement",
  "commissions.marked": "Commissions marquées comme payées",
  "commissions.none": "Aucune commission ici.",
  "commissions.choose": "Choisir la commission de {name}",
  "commissions.refund": "Remboursement",
  "commissions.base": "Base",
  "commissions.commission": "Commission",

  "payouts.title": "Versements",
  "payouts.prepare": "Préparer les versements",
  "payouts.prepared": "Versements préparés à partir des sommes dues",
  "payouts.approve": "Approuver et envoyer",
  "payouts.approved": "Versements approuvés et envoyés",
  "payouts.none": "Aucun versement pour le moment.",
  "payouts.choose": "Choisir le versement de {name}",
  "payouts.provider": "Prestataire",
  "payouts.details": "Détails",
  "email.affiliate_sign_in": "Lien de connexion d’un affilié",
  "email.affiliate_payout_method_missing": "Mode de paiement à choisir",
  "email.affiliate_payout_method_changed": "Mode de paiement modifié",
  "emailValue.provider": "Service de paiement",
  "setting.defaultCommissionRate": "Commission par défaut (0,1 = 10 %)",
  "setting.attributionWindowDays": "Jours pendant lesquels un lien compte après une visite",
  "setting.payoutSchedule": "Versements",
  "setting.payoutMinimum": "Versement minimal",
  "setting.payoutAutomatic": "Envoyer les versements sans validation",
  "setting.payoutProviders": "Versements envoyés par (aucun : vous payez vous-même)",
  "setting.sessionDays": "Jours pendant lesquels un affilié reste connecté",
  "off.title": "Désactiver les affiliés ?",
  "off.text":
    "Les liens et les codes ne rapportent plus de commission. Celles déjà gagnées restent payées.",
  "emailGroup.affiliates": "Affiliés",
};

/** What the shop shows, in French. */
export const shop: TextsLike<typeof en.shop> = {
  "affiliate.welcome": "{name} nous recommande",
  "affiliate.code": "Utilisez le code {code} pour votre commande",
  "affiliate.apply": "Appliquer le code",
  "affiliate.applied": "Le code {code} s’applique à votre panier",
  "affiliate.shop": "Voir les produits",
  "affiliate.signIn": "Espace affilié",
  "affiliate.link": "Votre lien",
  "affiliate.codes": "Vos codes",
  "affiliate.rate": "Votre commission : {rate} %",
  "affiliate.totals": "Vos commissions",
  "affiliate.payouts": "Vos versements",
  "affiliate.nothing": "Rien pour le moment.",
  "affiliate.PENDING": "En attente de la fin du délai de retour",
  "affiliate.APPROVED": "Approuvée",
  "affiliate.PAID": "Versée",
  "affiliate.VOIDED": "Annulée",
  "affiliate.SENT": "En cours",
  "affiliate.FAILED": "Échoué",
  "affiliate.method": "Votre mode de versement",
  "affiliate.methodReady": "Versement par {provider}",
  "affiliate.methodMissing": "Choisissez votre mode de versement.",
  "affiliate.payoutEmail": "Votre e-mail chez {provider}",
  "affiliate.useMethod": "Recevoir mes versements avec {provider}",
  "affiliate.signInAgain":
    "Pour votre sécurité, reconnectez-vous pour changer votre mode de versement.",
  "affiliate.footer": "Affiliés",
};

/** What the operators are alerted about, in French. */
export const alerts: TextsLike<typeof en.alerts> = {
  "payoutsToApprove.title": "Des versements aux affiliés attendent votre accord",
  "payoutsToApprove.text": "Prêts dans Affiliés : {count}",
  "payoutFailed.title": "Un versement à un affilié a échoué",
  "payoutFailed.text": "{id} : {reason}. Ses commissions seront dans le prochain versement",
  "affiliateErasure.title": "Un affilié a demandé la suppression de ses données",
  "affiliateErasure.text": "Versez le solde, puis fermez et anonymisez l’affilié",
};

/** The emails, before an operator changes them, in French. */
export const emails: TextsLike<typeof en.emails> = {
  affiliate_sign_in: {
    subject: "Votre lien de connexion à l’espace partenaire",
    text: [
      "Ouvrez ce lien pour voir vos commissions chez {store_name}. Il fonctionne une seule fois, pendant {valid_minutes} minutes.",
      "Si vous ne l’avez pas demandé, ignorez cet e-mail.",
    ],
    action: "Me connecter",
  },
  affiliate_payout_method_missing: {
    subject: "Dites-nous comment vous verser vos commissions",
    text: [
      "Bonjour {first_name},",
      "Des commissions vous attendent, mais nous ne savons pas où les envoyer. Choisissez votre mode de versement ; votre solde est conservé d’ici là.",
    ],
    action: "Choisir mon mode de versement",
  },
  affiliate_payout_method_changed: {
    subject: "Votre mode de versement a changé",
    text: [
      "Bonjour {first_name},",
      "Vos commissions sont désormais versées par {provider}. Si vous n’êtes pas à l’origine de ce changement, écrivez tout de suite à {support_email}.",
    ],
  },
};

/** What the store adds to its own pages, once the module is on, in French. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Affiliation** : l’affilié qui vous a envoyé (\`moduler_ref\`, {{affiliates.attributionWindowDays}} jours). Un affilié qui se connecte reçoit aussi le cookie de sa session (\`moduler_affiliate\`, {{affiliates.sessionDays}} jours), qui ne demande pas de consentement.`,
};

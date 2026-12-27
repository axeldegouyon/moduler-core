import type { SamplePages } from "../../pages.js";

/** The sample pages in French. */
export const fr: SamplePages = {
  terms: {
    title: "Conditions générales de vente",
    description: "Les conditions qui s’appliquent à toute commande.",
    content: `Ces conditions s’appliquent à toute commande passée sur ce site. **Ceci est un exemple : faites rédiger ou vérifier le vôtre par un juriste.**

## Vendeur

Le vendeur est présenté dans les [mentions légales](/legal-notice).

## Prix et paiement

Les prix sont en euros, TVA comprise. Le total, livraison comprise, est affiché avant le paiement.

## Livraison

Les délais et les prix sont sur la [page livraison](/shipping).

## Droit de rétractation

Vous pouvez vous rétracter dans le délai indiqué sur la [page retours](/returns), sans motif, [en ligne](/withdrawal).

## Abonnements

Cette partie s’applique aux produits vendus par abonnement.

- **Commande.** Vous choisissez la fréquence de livraison d’un produit parmi celles de sa page. Avant de payer, vous voyez le prix, la fréquence et le total des prochaines livraisons, et vous acceptez les paiements automatiques.
- **Paiement.** La première livraison est payée avec votre commande. Chacune des suivantes est débitée de votre carte enregistrée à sa date. Nous vous indiquons le montant et la date par e-mail au moins {{subscriptions.noticeDays}} jours avant. Un montant plus élevé n’est jamais débité sans vous avoir prévenu.
- **Modifications.** Dans votre [compte](/account), ou avec le lien de nos e-mails, vous pouvez sauter une livraison ou résilier. Dans votre compte, vous pouvez aussi suspendre l’abonnement, ou changer sa fréquence, la quantité, l’adresse ou la carte.
- **Durée.** L’abonnement est sans durée minimale. Vous pouvez le résilier en ligne à tout moment et sans frais : plus rien n’est débité ensuite.
- **Paiement refusé.** Nous faisons {{subscriptions.retry.attempts}} tentatives en {{subscriptions.retry.overDays}} jours, puis l’abonnement est suspendu. Rien n’est envoyé sans paiement.
- **Produit indisponible.** La livraison est reportée de {{subscriptions.postponeDays}} jours, et rien n’est débité entre-temps.
- **Fin d’une offre.** Quand nous cessons de proposer un produit par abonnement, ou à votre fréquence, vous recevez encore une livraison, puis votre abonnement prend fin automatiquement. Nous vous prévenons par e-mail. Vous pouvez le garder en choisissant une autre fréquence, si le produit en propose encore une.
- **Rétractation.** Le droit de rétractation s’applique à votre abonnement et aux produits que vous recevez, comme indiqué ci-dessus.

## Garanties légales

Vous bénéficiez de la garantie légale de conformité pendant deux ans après la livraison.

## Litiges

Écrivez-nous d’abord depuis la [page contact](/contact). Vous pouvez aussi saisir le médiateur indiqué dans les mentions légales.`,
  },
  privacy: {
    title: "Politique de confidentialité",
    description: "Ce que nous faisons de vos données personnelles.",
    content: `**Ceci est un exemple : complétez-le avec vos propres traitements.**

## Ce que nous collectons

Pour livrer une commande, il nous faut votre nom, votre adresse, votre e-mail et votre téléphone. Nous transmettons l’adresse à ceux qui préparent et livrent la commande, rien de plus.

## Pourquoi et combien de temps

- Commandes : pour exécuter le contrat, puis pendant la durée imposée par la loi comptable.
- E-mails d’offres : seulement avec votre accord, jusqu’à son retrait.
- Mesure et publicité : seulement avec votre accord. Voir la [politique de cookies](/cookies).

## Vos droits

Vous pouvez [recevoir une copie de vos données ou les faire supprimer](/privacy-request) à tout moment. Vous pouvez aussi saisir la CNIL.`,
  },
  shipping: {
    title: "Livraison",
    description: "Délais, prix et pays de livraison.",
    content: `Nous livrons en France, en Belgique, en Allemagne, en Espagne, en Italie et aux Pays-Bas.

Les dates et le prix exacts pour votre pays sont sur chaque page produit et au moment de payer. Vous recevez un e-mail à chaque étape et pouvez [suivre votre commande](/order-status) à tout moment.`,
  },
  returns: {
    title: "Retours et remboursements",
    description: "Comment renvoyer un produit et sous quel délai nous vous remboursons.",
    content: `Vous avez {{returns.windowDays}} jours après la livraison pour changer d’avis.

1. Ouvrez la [page de rétractation](/withdrawal) et choisissez les articles.
2. Suivez les instructions reçues par e-mail.
3. Nous vous remboursons sous 14 jours, avec le moyen de paiement utilisé.

Si le produit est arrivé abîmé, [écrivez-nous](/contact) avec une photo : nous prenons le retour en charge.`,
  },
  "legal-notice": {
    title: "Mentions légales",
    description: "Qui édite ce site.",
    content: `**Ceci est un exemple : remplacez-le par les informations de votre société.**

- Éditeur : {{identity.legalEntity.name}}, {{identity.legalEntity.address}}
- Immatriculation : {{identity.legalEntity.registrationNumber}}
- Numéro de TVA : {{identity.legalEntity.vatNumber}}
- Directeur de la publication : à compléter
- Hébergeur : nom, adresse et téléphone à compléter
- Médiateur de la consommation : nom et site à compléter`,
  },
  contact: {
    title: "Nous contacter",
    description: "Une question sur un produit ou une commande ?",
    content: `Nous répondons sous un jour ouvré. Pour une commande, [sa page de suivi](/order-status) est le moyen le plus rapide de savoir où elle est.`,
  },
  cookies: {
    title: "Politique de cookies",
    description: "Les cookies et traceurs utilisés par ce site.",
    content: `## Nécessaires au fonctionnement

Ces cookies gardent votre panier, votre session, votre langue et votre choix de confidentialité. Ils ne demandent pas de consentement.

| Cookie | Usage | Durée |
| --- | --- | --- |
| \`moduler_cart\` | Votre panier | 30 jours |
| \`moduler_customer\`, \`moduler_affiliate\` | Votre session | {{security.customerSessionDays}} jours pour un client, {{security.affiliateSessionDays}} pour un affilié |
| \`moduler_order\` | La confirmation de votre dernière commande | 1 jour |
| \`moduler_code\` | Un code en attente de votre premier produit | 1 jour |
| \`moduler_locale\` | La langue que vous avez choisie | 1 an |
| \`moduler_consent\` | Votre choix de confidentialité | {{consent.validDays}} jours |
| \`moduler_capture\` | Ne pas redemander votre e-mail | {{lifecycle.emailFormRepeatDays}} jours |

Nous comptons aussi les visites avec un outil sans cookie, qui ne vous reconnaît pas.

## Seulement avec votre accord

- **Mesure** : des enregistrements de l’utilisation des pages, sans ce que vous saisissez.
- **Marketing** : le pixel Meta (\`_fbp\`, 3 mois), Google Ads (\`_gcl_au\`, 3 mois) et l’affilié qui vous a envoyé (\`moduler_ref\`, {{affiliates.attributionWindowDays}} jours).

Vous pouvez changer d’avis à tout moment avec le bouton « Mes choix de confidentialité » en bas de chaque page.`,
  },
  about: {
    title: "À propos",
    description: "Qui nous sommes et comment nous choisissons nos produits.",
    content: `Nous sommes une petite équipe qui aime les objets simples. Nous essayons chacun d’eux chez nous avant de le vendre.

{{products:tableware}}`,
  },
};

import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** The first emails of the campaigns, in French. */
export const campaigns: TextsLike<typeof en.campaigns> = {
  cart_abandoned: [
    {
      subject: "Votre panier vous attend",
      text: ["Vous avez laissé des articles dans votre panier. Ils y sont toujours."],
      action: "Retrouver mon panier",
    },
    {
      subject: "Vous hésitez encore ?",
      text: [
        "Votre panier est toujours ouvert. Une question avant de commander ? Répondez à cet e-mail.",
      ],
      action: "Retrouver mon panier",
    },
    {
      subject: "Une offre pour votre panier",
      text: ["Utilisez le code {coupon_code} sur votre panier. Il fonctionne une seule fois."],
      action: "Utiliser mon code",
    },
  ],
  browse_abandoned: {
    subject: "Avez-vous trouvé ce que vous cherchiez ?",
    text: [
      "Vous avez regardé nos produits récemment. Si vous hésitez, répondez à cet e-mail : nous pouvons vous aider.",
    ],
    action: "Voir la boutique",
  },
  how_to_use: {
    subject: "Bien démarrer avec votre commande",
    text: ["Écrivez ici comment utiliser les produits de la boutique."],
    action: "Voir la boutique",
  },
  review_request: {
    subject: "Que pensez-vous de votre commande ?",
    text: [
      "Vous avez reçu votre commande il y a quelque temps. Votre avis, bon ou mauvais, aide les prochains clients à choisir.",
    ],
    action: "Donner mon avis",
  },
  cross_sell: {
    subject: "Besoin de commander à nouveau ?",
    text: [
      "Votre dernière commande touche peut-être à sa fin. Vous pouvez reprendre les mêmes articles en quelques clics.",
    ],
    action: "Voir la boutique",
  },
  customer_inactive: [
    {
      subject: "Cela fait un moment",
      text: ["Nous ne vous avons pas vu depuis quelque temps. Voici les nouveautés."],
      action: "Voir la boutique",
    },
    {
      subject: "Un code pour votre prochaine commande",
      text: [
        "Utilisez le code {coupon_code} sur votre prochaine commande. Il fonctionne une seule fois.",
      ],
      action: "Utiliser mon code",
    },
  ],
};

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.adminKey": "Clé d’administration",
  "setting.marketingGroupId": "Identifiant du groupe d’abonnement (un nouvel UUID)",
  "setting.url": "Adresse",
  "setting.workspaceId": "Identifiant de l’espace de travail",
  "setting.writeKey": "Clé d’écriture",
};

/** The end of each campaign. */
export const labels: TextsLike<typeof en.labels> = { unsubscribe: "Se désinscrire" };

import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the operators are alerted about, in French. */
export const alerts: TextsLike<typeof en.alerts> = {
  "lowMargin.title": "Produits sous la marge que vous avez fixée",
  "lowMargin.text": "{products}",
};

/** What the admin shows, in French. */
export const admin: TextsLike<typeof en.admin> = {
  "menu.economics": "Marges et bénéfices",
  "menu.results": "Résultats",

  "economics.title": "Rentabilité par produit",
  "economics.none":
    "Indiquez le coût de vos produits, dans la page « Livraison et fournisseurs », pour voir leurs marges.",
  "economics.price": "Prix HT",
  "economics.cost": "Coût du produit et de la livraison",
  "economics.fees": "Frais de paiement",
  "economics.returns": "Retours",
  "economics.margin": "Marge",
  "economics.low": "sous le minimum",
  "economics.breakEvenRoas": "ROAS d’équilibre",
  "economics.breakEvenCpa": "CPA d’équilibre",
  "economics.targetRoas": "ROAS cible",

  "pnl.title": "Résultat par jour",
  "pnl.from": "Du",
  "pnl.to": "Au",
  "pnl.enter": "Saisir une dépense publicitaire",
  "pnl.enterTitle": "Saisir la dépense publicitaire d’un jour",
  "pnl.enterText": "Un jour saisi à nouveau est remplacé.",
  "pnl.saved": "Dépense enregistrée",
  "pnl.import": "Importer des dépenses",
  "pnl.importText": "Colonnes : {columns}. Les jours s’écrivent AAAA-MM-JJ.",
  "pnl.imported": "Dépenses importées",
  "pnl.none": "Aucun jour dans cette période.",
  "pnl.day": "Jour",
  "pnl.channel": "Canal",
  "pnl.orders": "Commandes",
  "pnl.revenue": "Chiffre d’affaires HT",
  "pnl.products": "Produits",
  "pnl.shipping": "Livraison",
  "pnl.refunds": "Remboursements",
  "pnl.fees": "Frais",
  "pnl.ads": "Publicité",
  "pnl.mer": "MER",
  "pnl.profit": "Bénéfice",
  "pnl.cause": "Cause",
  "pnl.explain": "Expliquer",
  "pnl.explainTitle": "Qu’est-ce qui explique le {day} ?",
  "pnl.noteSaved": "Note enregistrée",
  "setting.paymentFeePercent": "Frais de paiement (%)",
  "setting.paymentFeeFixed": "Frais de paiement par commande",
  "setting.returnAllowancePercent": "Part du prix réservée aux retours (%)",
  "setting.targetProfitPerOrder": "Bénéfice visé par commande",
  "setting.breakEvenRoasAlert": "ROAS d’équilibre maximal accepté",
  "setting.marginFloorPercent": "Marge minimale acceptée (%)",
};

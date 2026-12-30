import type { TextsLike } from "@moduler/contracts";
import type { alerts as en } from "../en/alerts.js";

/** What the operators are alerted about, in French. */
export const alerts: TextsLike<typeof en> = {
  "eventsLost.title": "Des événements n’ont pas été transmis",
  "eventsLost.text": "Vers {sink}, après 24 heures de tentatives : {count}. Le premier est {first}",
  "webhookDisabled.title": "Un webhook a été désactivé",
  "webhookDisabled.text": "Le point de réception {id} a échoué trop de fois de suite",
  "paymentFailed.title": "Le paiement d’une commande n’a pas pu être encaissé",
  "paymentFailed.text":
    "Commande {number} : vérifiez son paiement, puis encaissez ou annulez la commande",
  "refundFailed.title": "Un remboursement n’a pas pu être envoyé",
  "refundFailed.text":
    "Commande {number}, {amount} : {reason}. Envoyez-le depuis la page du prestataire de paiement",
  "withdrawalToSettle.title": "Une rétractation demande votre intervention",
  "withdrawalToSettle.text":
    "Commande {number} : traitez la rétractation et remboursez-la sous 14 jours",
  "invoiceNotIssued.title": "Une facture n’a pas pu être émise",
  "invoiceNotIssued.text":
    "Commande {number} : il manque sa facture ou un avoir. Le journal du serveur dit pourquoi",
  "disputeOpened.title": "Un client conteste un paiement",
  "disputeOpened.text":
    "Commande {number}, {amount} (référence {reference}) : répondez avant le {date}, sinon l’argent est perdu",
  "disputeDue.title": "L’échéance d’un litige approche",
  "disputeDue.text":
    "Commande {number}, {amount} (référence {reference}) : personne n’a encore répondu, et l’échéance est le {date}",
  "disputeWon.title": "Un litige a été gagné",
  "disputeWon.text": "Commande {number} : la boutique garde {amount} (référence {reference})",
  "disputeLost.title": "Un litige a été perdu",
  "disputeLost.text":
    "Commande {number} : {amount} rendus au client (référence {reference}). Corrigez la facture si votre comptable le demande",
  "moduleUpdateFailed.title": "Une mise à jour automatique a échoué",
  "moduleUpdateFailed.text":
    "La boutique fonctionne avec sa version précédente. {names} : {reason}",
};

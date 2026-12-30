import type { TextsLike } from "@moduler/contracts";
import type { emails as en } from "../en/emails.js";

/** The default emails in French. */
export const emails: TextsLike<typeof en> = {
  order_placed: {
    subject: "Votre commande {order_number} est confirmée",
    text: [
      "Bonjour {first_name},",
      "Merci pour votre commande {order_number}. Son montant est de {total_text}.",
      "Nous vous écrirons à nouveau lors de son expédition.",
    ],
    action: "Suivre ma commande",
  },
  order_preparing: {
    subject: "Votre commande {order_number} est en préparation",
    text: ["Bonjour {first_name},", "Votre commande {order_number} est en cours de préparation."],
    action: "Suivre ma commande",
  },
  order_shipped: {
    subject: "Votre commande {order_number} est en route",
    text: ["Bonjour {first_name},", "Votre commande {order_number} a quitté notre entrepôt."],
    action: "Suivre ma commande",
  },
  order_delivered: {
    subject: "Votre commande {order_number} a été livrée",
    text: [
      "Bonjour {first_name},",
      "Votre commande {order_number} a été livrée. En cas de problème, répondez à cet e-mail.",
    ],
    action: "Voir ma commande",
  },
  order_cancelled: {
    subject: "Votre commande {order_number} a été annulée",
    text: [
      "Bonjour {first_name},",
      "Votre commande {order_number} a été annulée. Si vous l’avez payée, vous êtes remboursé sur le moyen de paiement utilisé.",
    ],
    action: "Voir ma commande",
  },
  order_refunded: {
    subject: "Remboursement de votre commande {order_number}",
    text: [
      "Bonjour {first_name},",
      "Nous avons remboursé {refunded_text} sur le moyen de paiement utilisé. Votre banque peut mettre quelques jours à l’afficher.",
    ],
    action: "Voir ma commande",
  },
  withdrawal_acknowledged: {
    subject: "Nous avons reçu votre rétractation pour la commande {order_number}",
    text: [
      "Bonjour {withdrawn_by},",
      "Le {withdrawn_at}, vous nous avez informés de votre rétractation pour la commande {order_number}, pour les articles ci-dessous.",
      "{return_instructions}",
      "Nous vous rembourserons sous 14 jours. Le remboursement peut attendre la réception des articles ou la preuve de leur envoi.",
    ],
    action: "Voir ma commande",
  },
  privacy_confirm: {
    subject: "Confirmez votre demande sur vos données personnelles",
    text: [
      "Nous avons reçu une demande sur les données personnelles liées à cette adresse e-mail.",
      "Pour la confirmer, ouvrez le lien ci-dessous. Si vous n’avez rien demandé, ignorez cet e-mail.",
    ],
    action: "Confirmer ma demande",
  },
  customer_sign_in: {
    subject: "Votre lien de connexion",
    text: [
      "Ouvrez ce lien pour vous connecter à {store_name}. Il fonctionne une seule fois, pendant {valid_minutes} minutes.",
      "Si vous ne l’avez pas demandé, ignorez cet e-mail.",
    ],
    action: "Me connecter",
  },
  contact_message: {
    subject: "Message de {name}",
    text: ["{name} ({reply_to}) a écrit avec le formulaire de contact :", "{message}"],
  },
  operator_alert: { subject: "{title}", text: ["{title}", "{description}"] },
  operator_password_reset: {
    subject: "Choisissez un nouveau mot de passe pour l’administration",
    text: [
      "Ouvrez ce lien pour choisir un nouveau mot de passe pour l’administration de {store_name}.",
      "Si vous ne l’avez pas demandé, ignorez cet e-mail : votre mot de passe ne change pas.",
    ],
    action: "Choisir un mot de passe",
  },
  operator_invite: {
    subject: "Vous êtes invité dans l’administration de {store_name}",
    text: [
      "Ouvrez ce lien pour créer votre compte dans l’administration de {store_name}. Il est valable 24 heures.",
      "Si vous ne connaissez pas cette boutique, ignorez cet e-mail.",
    ],
    action: "Créer mon compte",
  },
};

/** What is written around the emails. */
export const labels = { withdraw: "Renoncer au contrat ici" };

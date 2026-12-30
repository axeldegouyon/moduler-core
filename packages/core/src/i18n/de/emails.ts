import type { TextsLike } from "@moduler/contracts";
import type { emails as en } from "../en/emails.js";

/** The default emails in German. */
export const emails: TextsLike<typeof en> = {
  order_placed: {
    subject: "Ihre Bestellung {order_number} ist bestätigt",
    text: [
      "Guten Tag {first_name},",
      "vielen Dank für Ihre Bestellung {order_number}. Der Gesamtbetrag ist {total_text}.",
      "Wir schreiben Ihnen erneut, sobald sie versandt wird.",
    ],
    action: "Bestellung verfolgen",
  },
  order_preparing: {
    subject: "Ihre Bestellung {order_number} wird vorbereitet",
    text: ["Guten Tag {first_name},", "Ihre Bestellung {order_number} wird gerade vorbereitet."],
    action: "Bestellung verfolgen",
  },
  order_shipped: {
    subject: "Ihre Bestellung {order_number} ist unterwegs",
    text: ["Guten Tag {first_name},", "Ihre Bestellung {order_number} hat unser Lager verlassen."],
    action: "Bestellung verfolgen",
  },
  order_delivered: {
    subject: "Ihre Bestellung {order_number} wurde zugestellt",
    text: [
      "Guten Tag {first_name},",
      "Ihre Bestellung {order_number} wurde zugestellt. Falls etwas nicht stimmt, antworten Sie auf diese E-Mail.",
    ],
    action: "Bestellung ansehen",
  },
  order_cancelled: {
    subject: "Ihre Bestellung {order_number} wurde storniert",
    text: [
      "Guten Tag {first_name},",
      "Ihre Bestellung {order_number} wurde storniert. Falls Sie bereits bezahlt haben, erhalten Sie das Geld über die verwendete Zahlungsart zurück.",
    ],
    action: "Bestellung ansehen",
  },
  order_refunded: {
    subject: "Erstattung für Ihre Bestellung {order_number}",
    text: [
      "Guten Tag {first_name},",
      "Wir haben {refunded_text} über die verwendete Zahlungsart erstattet. Bis Ihre Bank den Betrag anzeigt, können einige Tage vergehen.",
    ],
    action: "Bestellung ansehen",
  },
  withdrawal_acknowledged: {
    subject: "Wir haben Ihren Widerruf zur Bestellung {order_number} erhalten",
    text: [
      "Guten Tag {withdrawn_by},",
      "am {withdrawn_at} haben Sie uns mitgeteilt, dass Sie die Bestellung {order_number} für die unten aufgeführten Artikel widerrufen.",
      "{return_instructions}",
      "Wir erstatten Ihnen den Betrag innerhalb von 14 Tagen. Wir können die Erstattung zurückhalten, bis wir die Artikel erhalten haben oder Sie den Versand nachgewiesen haben.",
    ],
    action: "Bestellung ansehen",
  },
  privacy_confirm: {
    subject: "Bestätigen Sie Ihre Anfrage zu Ihren personenbezogenen Daten",
    text: [
      "Wir haben eine Anfrage zu den personenbezogenen Daten erhalten, die mit dieser E-Mail-Adresse verknüpft sind.",
      "Öffnen Sie den Link unten, um sie zu bestätigen. Falls Sie nichts angefragt haben, ignorieren Sie diese E-Mail.",
    ],
    action: "Anfrage bestätigen",
  },
  customer_sign_in: {
    subject: "Ihr Anmeldelink",
    text: [
      "Öffnen Sie diesen Link, um sich bei {store_name} anzumelden. Er funktioniert einmal und gilt {valid_minutes} Minuten.",
      "Falls Sie ihn nicht angefordert haben, ignorieren Sie diese E-Mail.",
    ],
    action: "Anmelden",
  },
  contact_message: {
    subject: "Nachricht von {name}",
    text: ["{name} ({reply_to}) hat über das Kontaktformular geschrieben:", "{message}"],
  },
  operator_alert: { subject: "{title}", text: ["{title}", "{description}"] },
  operator_password_reset: {
    subject: "Neues Passwort für die Verwaltung wählen",
    text: [
      "Öffnen Sie diesen Link, um ein neues Passwort für die Verwaltung von {store_name} zu wählen.",
      "Falls Sie das nicht angefordert haben, ignorieren Sie diese E-Mail: Ihr Passwort bleibt unverändert.",
    ],
    action: "Passwort wählen",
  },
  operator_invite: {
    subject: "Einladung zur Verwaltung von {store_name}",
    text: [
      "Öffnen Sie diesen Link, um Ihr Konto in der Verwaltung von {store_name} zu erstellen. Er gilt 24 Stunden.",
      "Falls Sie diesen Shop nicht kennen, ignorieren Sie diese E-Mail.",
    ],
    action: "Mein Konto erstellen",
  },
};

/** What is written around the emails. */
export const labels = { withdraw: "Vertrag widerrufen" };

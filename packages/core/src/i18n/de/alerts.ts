import type { TextsLike } from "@moduler/contracts";
import type { alerts as en } from "../en/alerts.js";

/** What the operators are alerted about, in German. */
export const alerts: TextsLike<typeof en> = {
  "eventsLost.title": "Ereignisse wurden nicht zugestellt",
  "eventsLost.text": "An {sink}, nach 24 Stunden Versuchen: {count}. Das erste ist {first}",
  "webhookDisabled.title": "Ein Webhook wurde ausgeschaltet",
  "webhookDisabled.text": "Der Endpunkt {id} ist zu oft hintereinander fehlgeschlagen",
  "paymentFailed.title": "Die Zahlung einer Bestellung konnte nicht eingezogen werden",
  "paymentFailed.text":
    "Bestellung {number}: Zahlung prüfen, dann einziehen oder Bestellung stornieren",
  "refundFailed.title": "Eine Erstattung konnte nicht gesendet werden",
  "refundFailed.text":
    "Bestellung {number}, {amount}: {reason}. Senden Sie sie über die Seite des Zahlungsanbieters",
  "withdrawalToSettle.title": "Ein Widerruf erfordert Ihr Eingreifen",
  "withdrawalToSettle.text":
    "Bestellung {number}: Widerruf bearbeiten und innerhalb von 14 Tagen erstatten",
  "invoiceNotIssued.title": "Eine Rechnung konnte nicht ausgestellt werden",
  "invoiceNotIssued.text":
    "Bestellung {number}: Die Rechnung oder eine Gutschrift fehlt. Das Server-Protokoll nennt den Grund",
  "disputeOpened.title": "Ein Kunde ficht eine Zahlung an",
  "disputeOpened.text":
    "Bestellung {number}, {amount} (Referenz {reference}): Antworten Sie bis {date}, sonst ist das Geld verloren",
  "disputeDue.title": "Die Frist einer Anfechtung läuft bald ab",
  "disputeDue.text":
    "Bestellung {number}, {amount} (Referenz {reference}): Noch keine Antwort, die Frist endet am {date}",
  "disputeWon.title": "Eine Anfechtung wurde gewonnen",
  "disputeWon.text": "Bestellung {number}: Der Shop behält {amount} (Referenz {reference})",
  "disputeLost.title": "Eine Anfechtung wurde verloren",
  "disputeLost.text":
    "Bestellung {number}: {amount} gingen an den Kunden zurück (Referenz {reference}). Korrigieren Sie die Rechnung, falls Ihre Buchhaltung es verlangt",
  "moduleUpdateFailed.title": "Eine automatische Aktualisierung ist fehlgeschlagen",
  "moduleUpdateFailed.text": "Der Shop läuft mit seiner vorherigen Version. {names}: {reason}",
};

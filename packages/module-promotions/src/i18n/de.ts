import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "code.PERCENT": "Ein Prozentsatz",
  "code.FIXED": "Ein fester Betrag",
  "code.ITEMS": "Die Produkte",
  "code.SHIPPING": "Der Versand",
  "menu.promotions": "Aktionen und Codes",

  "promotions.intro": "Ein Rabatt im Warenkorb, automatisch oder mit einem Code.",
  "promotions.search": "Name oder Code",
  "promotions.none": "Keine Aktionen.",
  "promotions.create": "Aktion hinzufügen",
  "promotions.created": "Aktion hinzugefügt",
  "promotions.saved": "Aktion gespeichert",
  "promotions.code": "Code",
  "promotions.codeHint":
    "Was der Kunde eingibt. Nicht nötig, wenn der Rabatt automatisch gilt; weitere können folgen.",
  "promotions.automatic": "Automatisch",
  "promotions.codeCount": "{count} Codes",
  "promotions.discount": "Rabatt",
  "promotions.onShipping": "{amount} auf den Versand",
  "promotions.used": "Eingelöst",
  "promotions.kind": "Art des Rabatts",
  "promotions.percent": "Prozentsatz",
  "promotions.appliesTo": "Abgezogen von",
  "promotions.isAutomatic": "Ohne Code",
  "promotions.isAutomaticHint": "Jeder Warenkorb, der die Bedingungen erfüllt, erhält ihn.",
  "promotions.minimum": "Ab einem Betrag von",
  "promotions.minimumCurrency": "Währung dieses Betrags",
  "promotions.limit": "Wie oft",
  "promotions.limitHint": "Für alle Kunden zusammen. Leer bedeutet ohne Grenze.",
  "promotions.targets": "Produkte",
  "promotions.targetsHint":
    "Wählen Sie Kategorien oder Produkte. Ohne Auswahl zählt der ganze Shop.",
  "promotions.addProduct": "Produkt hinzufügen",
  "promotions.targetCount": "Kategorien und Produkte: {count}",
  "promotions.allStore": "Der ganze Shop",
  "promotions.delete": "Diese Aktion löschen?",
  "promotions.deleteText":
    "Ihre Codes funktionieren nicht mehr. Bestellungen, die sie nutzten, ändern sich nicht.",
  "promotions.deleted": "Aktion gelöscht",
  "promotions.codes": "Codes",
  "promotions.noCode": "Noch keine Codes.",
  "promotions.searchCode": "Code oder E-Mail",
  "promotions.addCode": "Code hinzufügen",
  "promotions.codeAdded": "Code hinzugefügt",
  "promotions.addCoupon": "Code für eine Person",
  "promotions.couponText":
    "Er gilt einmal, für eine E-Mail-Adresse: zum Beispiel als Ausgleich für ein Problem.",
  "promotions.newCoupon": "Der neue Code lautet:",
  "promotions.days": "Gültigkeit (Tage)",
  "promotions.for": "Für",
  "promotions.deleteCode": "Den Code {code} löschen?",
  "promotions.deleteCodeText": "Kunden können ihn nicht mehr verwenden.",
  "promotions.codeDeleted": "Code gelöscht",
  "setting.cartAbandonedOffer": "Kopierte Aktion für einen verlassenen Warenkorb",
  "setting.customerInactiveOffer": "Kopierte Aktion für einen inaktiven Kunden",
  "setting.offerDays": "Gültigkeit des Codes einer Erinnerung (Tage)",
  "setting.keepCodesDays": "Abgelaufene Codes (Tage)",
};

/** What the operators are alerted about, in German. */
export const alerts: TextsLike<typeof en.alerts> = {
  "reminderWithoutCode.title": "Eine Erinnerung wurde ohne ihren Code gesendet",
  "reminderWithoutCode.text": "Aktion {code}: {error}",
};

import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the operators are alerted about, in German. */
export const alerts: TextsLike<typeof en.alerts> = {
  "supplierCancelled.title": "Der Lieferant hat eine Bestellung storniert",
  "supplierCancelled.text":
    "Bestellung {number}: Versenden Sie sie anders oder stornieren Sie sie. Der Kunde wartet weiterhin darauf",
  "orderNotRouted.title": "Eine bezahlte Bestellung ist nicht beim Lieferanten",
  "orderNotRouted.text":
    "Bestellung {number}: Prüfen Sie, ob Produkte und Versandart zugeordnet sind",
  "cancelAtSupplier.title": "Stornieren Sie eine Bestellung im Lieferantenportal",
  "cancelAtSupplier.text": "Bestellung {number} (Lieferantenreferenz {reference}) wurde storniert",
  "returnAtSupplier.title": "Eröffnen Sie eine Retoure im Lieferantenportal",
  "returnAtSupplier.text": "Der Kunde schickt Bestellung {number} zurück",
  "returnToStore.title": "Ein Kunde schickt eine Bestellung zurück",
  "returnToStore.text": "Bestellung {number}: Teilen Sie dem Kunden mit, wohin er sie senden soll",
  "orderWaiting.title": "Eine Bestellung wartet darauf, aufgegeben zu werden",
  "orderWaiting.text": "Bestellung {number} ist nach {hours} Stunden nicht beim Lieferanten",
  "orderByHand.title": "Eine Bestellung muss von Hand aufgegeben werden",
  "orderByHand.text": "Bestellung {number} konnte nicht an den Lieferanten gesendet werden",
  "orderOnHold.title": "Der Lieferant hat eine Bestellung angehalten",
  "orderOnHold.text": "Bestellung {number}: {reason}",
  "progressNotSaved.title": "Der Fortschritt einer Bestellung konnte nicht gespeichert werden",
  "progressNotSaved.text": "Lieferantenbestellung {id}: {error}",
  "ratesChanged.title": "Die Versandtarife des Lieferanten haben sich geändert",
  "ratesChanged.text": "{changes}",
};

/** The words of the packing slip, in German. */
export const documents: TextsLike<typeof en.documents> = {
  packingSlip: "Lieferschein",
  reference: "Artikelnummer",
  order: "Bestellung",
  deliveredTo: "Lieferadresse",
  description: "Bezeichnung",
  quantity: "Menge",
  shipping: "Versand",
  page: "Seite {page} von {pages}",
};

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "code.SUBMITTED": "An den Lieferanten gesendet",
  "code.IN_MANUAL_QUEUE": "Von Hand aufzugeben",
  "code.ON_HOLD": "Angehalten",
  "code.callback": "der Lieferant",
  "code.poll": "der Lieferant",
  "code.BY_HAND": "Versand durch den Shop",
  "code.TO_PREPARE": "Vorzubereiten",
  "code.UNROUTED": "Niemand kann sie vorbereiten",

  "supplierPage.supplier": "Lieferant",
  "parcels.notSent":
    "Noch bereitet niemand diese Bestellung vor: Sie ist nicht bezahlt oder konnte nicht gesendet werden.",
  "parcels.progress": "Fortschritt",
  "parcels.history": "Verlauf",
  "parcels.expected": "Voraussichtliche Zustellung",
  "parcels.expectedDates": "{from} bis {to}",
  "returns.title": "Rücksendungen",
  "returns.none": "Keine Rücksendung",
  "returns.open": "Rücksendung eröffnen",
  "returns.openText":
    "Geben Sie an, wie viele Einheiten zurückkommen. Der Kunde erhält eine E-Mail, wie er sie zurücksendet.",
  "returns.opened": "Die Rücksendung ist eröffnet",
  "returns.receive": "Erhalten",
  "returns.receiveText":
    "Geben Sie an, was angekommen ist. Der Kunde erhält dafür sein Geld zurück.",
  "returns.received": "Die Rücksendung ist erhalten",
  "returns.isSellable": "Wieder verkäuflich",
  "returns.isSellableHint": "Die Einheiten gehen zurück in den Bestand.",
  "returns.cancel": "Rücksendung schließen",
  "returns.cancelText": "Nichts kommt zurück und nichts wird erstattet.",
  "returns.cancelled": "Die Rücksendung ist geschlossen",
  "setting.price": "Preis für den Kunden",
  "setting.freeOver": "Kostenlos ab einem Warenkorb von",
  "setting.packagingAllowanceG": "Gewicht der Verpackung (g)",
  "setting.rateChangeAlertPercent": "Hinweis, wenn sich ein Tarif des Lieferanten ändert um (%)",
  "setting.attempts": "Fehlversuche, bis ein Mitarbeiter nötig ist",
  "setting.alertAfterHours": "Stunden bis zum Hinweis auf eine wartende Bestellung",
  "variant.stockHint": "Bleibt es leer, ist es immer verfügbar.",
  "variant.weight": "Gewicht (Gramm)",
  "variant.weightHint": "Der Versandpreis hängt davon ab.",

  "menu.toShip": "Zu versenden",
  "menu.delivery": "Versand und Lieferanten",
  "suppliers.title": "Lieferanten",
  "menu.stock": "Bestand",

  "supplierOrder.placed": "Von Hand aufgegeben",
  "supplierOrder.placedTitle": "Im Lieferantenportal aufgegebene Bestellung erfassen",
  "supplierOrder.placedRef": "Referenz des Lieferanten",
  "supplierOrder.placedDone": "Die Bestellung hat die Warteschlange verlassen",
  "supplierOrder.update": "Status ändern",
  "supplierOrder.updateTitle": "Den Status der Bestellung ändern",
  "supplierOrder.updateText":
    "Jeder Status, auch ein früherer. Der Kunde erhält die übliche E-Mail. Eine Bestellung, die noch nicht beim Lieferanten ist, wird nicht mehr dorthin gesendet. Zum Stornieren nutzen Sie die Schaltfläche oben auf ihrer Seite: Das Geld geht dann ebenfalls zurück.",
  "supplierOrder.updateTextOwn":
    "Jeder Status, auch ein früherer. Der Kunde erhält die übliche E-Mail. Zum Stornieren nutzen Sie die Schaltfläche oben auf ihrer Seite: Das Geld geht dann ebenfalls zurück.",
  "supplierOrder.updateDone": "Status gespeichert",
  "supplierOrder.parcelHint":
    "Geben Sie Versanddienstleister und Nummer an, um ein Paket hinzuzufügen.",
  "supplierOrder.correct": "Korrigieren",
  "supplierOrder.correctTitle": "Das Paket korrigieren",
  "supplierOrder.corrected": "Paket gespeichert",
  "supplierOrder.packingSlip": "Lieferschein",
  "supplierOrder.stage": "Status",
  "supplierOrder.carrier": "Versanddienstleister",
  "supplierOrder.trackingNumber": "Sendungsnummer",
  "supplierOrder.trackingLink": "Link zur Sendungsverfolgung",

  "toShip.intro":
    "Bestellungen gehen von selbst an den Lieferanten. Die abgelehnten warten hier auf Sie.",
  "toShip.introOwn":
    "Die bezahlten Bestellungen, vorzubereiten und zu versenden. Ändern Sie nach und nach ihren Status: Die Kunden erhalten bei jedem Schritt eine E-Mail.",
  "toShip.onlyQueue": "Nur die, die auf Sie warten",
  "toShip.emptyQueue": "Keine Bestellung wartet auf Sie.",
  "toShip.noOrders": "Noch keine Bestellung zu versenden.",
  "toShip.content": "Inhalt",
  "toShip.supplierRef": "Lieferantenreferenz",
  "supplierPage.syncRates": "Versandtarife aktualisieren",
  "supplierPage.syncStock": "Bestand und Kosten aktualisieren",
  "supplierPage.synced": "Auf dem neuesten Stand",
  "supplierPage.map": "Produkt zuordnen",
  "supplierPage.mapTitle": "Variante einem Lieferantenprodukt zuordnen",
  "supplierPage.mapped": "Produkt zugeordnet",
  "supplierPage.supplierSku": "SKU des Lieferanten",
  "supplierPage.unitCost": "Stückkosten",
  "supplierPage.stock": "Bestand",
  "supplierPage.import": "CSV importieren",
  "supplierPage.importTitle": "Lieferantenprodukte importieren",
  "supplierPage.importText":
    "Spalten: {columns}. Bei einer fehlerhaften Zeile wird nichts gespeichert.",
  "supplierPage.imported": "Produkte importiert",
  "supplierPage.noProducts": "Noch kein Produkt zugeordnet.",
  "supplierPage.noMethods": "Noch keine Versandarten: Aktualisieren Sie die Tarife.",
  "supplierPage.method": "Versandart",
  "supplierPage.code": "Code",
  "supplierPage.offered": "Angeboten",
  "supplierPage.rates": "Tarife",

  "suppliers.intro":
    "Der aktive Lieferant erhält die nächsten Bestellungen. Bereits gesendete bleiben bei ihrem Lieferanten.",
  "suppliers.add": "Lieferanten hinzufügen",
  "suppliers.addText": "Er erhält erst nach der Aktivierung Bestellungen.",
  "suppliers.added": "Lieferant hinzugefügt",
  "suppliers.edit": "Lieferanten bearbeiten",
  "suppliers.saved": "Lieferant gespeichert",
  "suppliers.none": "Noch keine Lieferanten.",
  "suppliers.connector": "Modul",
  "suppliers.connectorHint":
    "Wie der Shop mit diesem Lieferanten spricht. Das lässt sich später nicht ändern. Weitere schalten Sie in den Modulen ein.",
  "suppliers.country": "Versendet aus (zwei Buchstaben)",
  "suppliers.keys": "Schlüssel",
  "suppliers.noKeys": "Benötigt keinen Schlüssel",
  "suppliers.allKeys": "Alle vorhanden",
  "suppliers.missingKeys": "Es fehlen: {names}",
  "suppliers.activate": "Aktivieren",
  "suppliers.activateTitle": "Die nächsten Bestellungen an {name} senden?",
  "suppliers.activateText":
    "Seine Versandtarife und Bestände ersetzen die des aktuellen Lieferanten. Kunden, die gerade bezahlen, müssen den Versand eventuell neu wählen.",
  "suppliers.activated": "Lieferant aktiviert",
  "delivery.external": "Externer Lieferant",
  "delivery.externalText":
    "Ein: Ein Lieferant bereitet die Bestellungen vor und versendet sie. Aus: Sie tun es selbst, auf der Seite „Zu versenden“.",
  "delivery.onTitle": "Die nächsten Bestellungen an einen Lieferanten senden?",
  "delivery.onText":
    "Sie gehen an den zuletzt genutzten Lieferanten, mit seinen Versandpreisen. Ordnen Sie ihm jedes Produkt zu, das Sie verkaufen: Eine Bestellung mit einem Produkt, das er nicht hat, wartet auf Sie.",
  "delivery.offTitle": "Die nächsten Bestellungen selbst versenden?",
  "delivery.offText":
    "Prüfen Sie Ihre Versandpreise unten und Ihren Bestand auf den Produktseiten. Laufende Bestellungen bleiben bei ihrem Lieferanten.",
  "delivery.turnOn": "Einschalten",
  "delivery.saved": "Gespeichert. Es gilt für die nächsten Bestellungen.",
  "delivery.prices": "Versandpreise",
  "delivery.pricesOwn":
    "Was die Kunden zahlen, inkl. MwSt. Ab dem Betrag aus den Shop-Einstellungen bleibt der Versand kostenlos.",
  "delivery.pricesSupplier":
    "Was {supplier} Ihnen berechnet. Die Shop-Einstellungen legen fest, was die Kunden zahlen.",
  "delivery.addMethod": "Versandart hinzufügen",
  "delivery.editMethod": "Versandart bearbeiten",
  "delivery.removeTitle": "{name} entfernen?",
  "delivery.removeText":
    "Kunden können sie nicht mehr wählen. Bestellungen mit dieser Versandart ändern sich nicht.",
  "delivery.handling": "Werktage für die Vorbereitung",
  "delivery.transit": "Werktage für die Lieferung",
  "delivery.daysHint": "Eine Zahl, oder zwei wie 2-5.",
  "delivery.priceLines": "Preise",
  "delivery.priceLinesHint":
    "Eine Zeile pro Preis: die Länder (zwei Buchstaben, oder * für alle anderen), das schwerste Paket in Gramm, der Preis. Zum Beispiel „de at 2000 4.90“, dann „* 2000 9.90“.",
  "delivery.others": "Andere Länder",
  "delivery.upTo": "bis {weight} g",
  "delivery.pricesSaved": "Preise gespeichert",
  "delivery.costs": "Kosten der Produkte",
  "delivery.costsText": "Nur für Margen und Gewinn. Kunden sehen sie nie.",
  "delivery.setCost": "Kosten angeben",
  "delivery.costSaved": "Kosten gespeichert",
  "delivery.noCosts": "Noch sind keine Kosten bekannt.",

  "stock.intro": "Was Sie im Lager zählen. Ein leeres Feld ist ein immer verfügbares Produkt.",
  "stock.search": "Name oder Artikelnummer",
  "stock.reserved": "In offenen Bestellungen",
  "stock.onHand": "Im Lager",
  "stock.countOf": "Einheiten von {name}",
  "stock.save": "Speichern ({count})",
  "stock.saved": "Bestand gespeichert",
};

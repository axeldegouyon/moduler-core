import type { TextsLike } from "@moduler/contracts";
import type { pages as en } from "../en/pages.js";

/** The sample pages in German. */
export const pages: TextsLike<typeof en> = {
  terms: {
    title: "Allgemeine Geschäftsbedingungen",
    description: "Die Bedingungen für jede Bestellung.",
    content: `Diese Bedingungen gelten für jede Bestellung auf dieser Website. **Dies ist ein Mustertext: Lassen Sie Ihren eigenen von einer Rechtsanwältin oder einem Rechtsanwalt schreiben oder prüfen.**

## Verkäufer

Die Angaben zum Verkäufer stehen im [Impressum](/legal-notice).

## Preise und Zahlung

Die Preise sind in Euro angegeben und enthalten die Mehrwertsteuer. Der Gesamtbetrag einschließlich Versand wird vor der Zahlung angezeigt.

## Lieferung

Lieferzeiten und Preise stehen auf der [Versandseite](/shipping).

## Widerrufsrecht

Sie können den Vertrag innerhalb der auf der [Rückgabeseite](/returns) genannten Frist ohne Angabe von Gründen [online](/withdrawal) widerrufen.

## Gesetzliche Gewährleistung

Für alle Produkte gilt die gesetzliche Gewährleistung von zwei Jahren ab der Lieferung.

## Streitigkeiten

Schreiben Sie uns zuerst über die [Kontaktseite](/contact). Sie können sich auch an die im Impressum genannte Verbraucherschlichtungsstelle wenden.`,
  },
  privacy: {
    title: "Datenschutzerklärung",
    description: "Was wir mit Ihren personenbezogenen Daten tun.",
    content: `**Dies ist ein Mustertext: Ergänzen Sie ihn um Ihre eigenen Verarbeitungen.**

## Welche Daten wir erheben

Um eine Bestellung zu liefern, benötigen wir Ihren Namen, Ihre Adresse, Ihre E-Mail-Adresse und Ihre Telefonnummer. Ihre Adresse geben wir an diejenigen weiter, die Ihre Bestellung vorbereiten und liefern, mehr nicht.

## Wofür und wie lange

- Bestellungen: zur Erfüllung des Vertrags, danach für die gesetzliche Aufbewahrungsfrist.
- E-Mails mit Angeboten: nur mit Ihrer Einwilligung, bis Sie diese widerrufen.
- Messung und Werbung: nur mit Ihrer Einwilligung. Siehe die [Cookie-Richtlinie](/cookies).

## Ihre Rechte

Sie können jederzeit [eine Kopie Ihrer Daten erhalten oder sie löschen lassen](/privacy-request). Außerdem können Sie sich bei einer Datenschutz-Aufsichtsbehörde beschweren.`,
  },
  shipping: {
    title: "Versand",
    description: "Lieferzeiten, Preise und Länder.",
    content: `Wir liefern nach Frankreich, Belgien, Deutschland, Spanien, Italien und in die Niederlande.

Die genauen Termine und Preise für Ihr Land finden Sie auf jeder Produktseite und an der Kasse. Sie erhalten bei jedem Schritt eine E-Mail und können [Ihre Bestellung jederzeit verfolgen](/order-status).`,
  },
  returns: {
    title: "Rückgabe und Erstattung",
    description: "Wie Sie ein Produkt zurücksenden und wann Sie Ihr Geld erhalten.",
    content: `Sie haben nach der Lieferung {{returns.windowDays}} Tage Zeit, es sich anders zu überlegen.

1. Öffnen Sie die [Widerrufsseite](/withdrawal) und wählen Sie die Artikel aus.
2. Folgen Sie den Anweisungen, die wir Ihnen per E-Mail senden.
3. Wir erstatten den Betrag innerhalb von 14 Tagen über die von Ihnen genutzte Zahlungsart.

Falls das Produkt beschädigt angekommen ist, [schreiben Sie uns](/contact) mit einem Foto: Wir kümmern uns um die Rücksendung.`,
  },
  "legal-notice": {
    title: "Impressum",
    description: "Wer diese Website betreibt.",
    content: `**Dies ist ein Mustertext: Ersetzen Sie ihn durch die Angaben Ihres Unternehmens.**

- Anbieter: {{identity.legalEntity.name}}, {{identity.legalEntity.address}}
- Registernummer: {{identity.legalEntity.registrationNumber}}
- Umsatzsteuer-Identifikationsnummer: {{identity.legalEntity.vatNumber}}
- Vertretungsberechtigte Person: zu ergänzen
- Hosting: Name, Anschrift und Telefonnummer zu ergänzen
- Verbraucherschlichtungsstelle: Name und Website zu ergänzen`,
  },
  contact: {
    title: "Kontakt",
    description: "Fragen Sie uns alles zu einem Produkt oder einer Bestellung.",
    content: `Wir antworten innerhalb eines Werktags. Wo Ihre Bestellung gerade ist, erfahren Sie am schnellsten auf [ihrer Statusseite](/order-status).`,
  },
  cookies: {
    title: "Cookie-Richtlinie",
    description: "Die Cookies und Tracker, die diese Website verwendet.",
    content: `## Für den Betrieb des Shops nötig

Diese Cookies speichern Ihren Warenkorb, Ihre Sitzung, Ihre Sprache und Ihre Datenschutzauswahl. Sie erfordern keine Einwilligung.

| Cookie | Zweck | Dauer |
| --- | --- | --- |
| \`moduler_cart\` | Ihr Warenkorb | 30 Tage |
| \`moduler_customer\` | Ihre Sitzung | {{security.customerSessionDays}} Tage |
| \`moduler_order\` | Die Bestätigung Ihrer letzten Bestellung | 1 Tag |
| \`moduler_code\` | Ein Code, der auf Ihr erstes Produkt wartet | 1 Tag |
| \`moduler_locale\` | Die von Ihnen gewählte Sprache | 1 Jahr |
| \`moduler_consent\` | Ihre Datenschutzauswahl | {{consent.validDays}} Tage |
| \`moduler_capture\` | Nicht erneut nach Ihrer E-Mail-Adresse fragen | {{lifecycle.emailFormRepeatDays}} Tage |

## Nur mit Ihrer Einwilligung

Sie können Ihre Auswahl jederzeit über die Schaltfläche „Datenschutzeinstellungen“ am Ende jeder Seite ändern.`,
  },
  about: {
    title: "Über uns",
    description: "Wer wir sind und wie wir unsere Produkte auswählen.",
    content: `Wir sind ein kleines Team mit einer Vorliebe für schlichte Dinge. Jedes Produkt testen wir zu Hause, bevor wir es verkaufen.

{{products:tableware}}`,
  },
};

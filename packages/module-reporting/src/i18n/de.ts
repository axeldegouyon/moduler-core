import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the operators are alerted about, in German. */
export const alerts: TextsLike<typeof en.alerts> = {
  "lowMargin.title": "Produkte unter der festgelegten Marge",
  "lowMargin.text": "{products}",
};

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "menu.economics": "Margen und Gewinn",
  "menu.results": "Ergebnisse",

  "economics.title": "Rentabilität pro Produkt",
  "economics.none":
    "Geben Sie auf der Seite „Versand und Lieferanten“ die Kosten Ihrer Produkte an, um ihre Margen zu sehen.",
  "economics.price": "Preis ohne MwSt.",
  "economics.cost": "Produkt- und Versandkosten",
  "economics.fees": "Zahlungsgebühren",
  "economics.returns": "Retouren",
  "economics.margin": "Marge",
  "economics.low": "unter dem Minimum",
  "economics.breakEvenRoas": "Break-even-ROAS",
  "economics.breakEvenCpa": "Break-even-CPA",
  "economics.targetRoas": "Ziel-ROAS",

  "pnl.title": "Tagesergebnis",
  "pnl.from": "Von",
  "pnl.to": "Bis",
  "pnl.enter": "Werbeausgaben eingeben",
  "pnl.enterTitle": "Werbeausgaben eines Tages eingeben",
  "pnl.enterText": "Ein erneut eingegebener Tag wird ersetzt.",
  "pnl.saved": "Ausgaben gespeichert",
  "pnl.import": "Ausgaben importieren",
  "pnl.importText": "Spalten: {columns}. Tage im Format JJJJ-MM-TT.",
  "pnl.imported": "Ausgaben importiert",
  "pnl.none": "Keine Tage in diesem Zeitraum.",
  "pnl.day": "Tag",
  "pnl.channel": "Kanal",
  "pnl.orders": "Bestellungen",
  "pnl.revenue": "Umsatz ohne MwSt.",
  "pnl.products": "Produkte",
  "pnl.shipping": "Versand",
  "pnl.refunds": "Erstattungen",
  "pnl.fees": "Gebühren",
  "pnl.ads": "Werbung",
  "pnl.mer": "MER",
  "pnl.profit": "Gewinn",
  "pnl.cause": "Ursache",
  "pnl.explain": "Erklären",
  "pnl.explainTitle": "Was erklärt den {day}?",
  "pnl.noteSaved": "Notiz gespeichert",
  "setting.paymentFeePercent": "Zahlungsgebühr (%)",
  "setting.paymentFeeFixed": "Zahlungsgebühr pro Bestellung",
  "setting.returnAllowancePercent": "Anteil des Preises für Rückgaben (%)",
  "setting.targetProfitPerOrder": "Zielgewinn pro Bestellung",
  "setting.breakEvenRoasAlert": "Höchster akzeptierter Break-even-ROAS",
  "setting.marginFloorPercent": "Kleinste akzeptierte Marge (%)",
};

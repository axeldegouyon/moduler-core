import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "code.affiliate": "Affiliate",
  "code.weekly": "Jede Woche",
  "code.monthly": "Jeden Monat",
  "menu.affiliates": "Affiliates",

  "affiliates.intro":
    "Eine Provision wird freigegeben, sobald die Rückgabefrist ihrer Bestellung abgelaufen ist.",
  "affiliates.add": "Affiliate hinzufügen",
  "affiliates.added": "Affiliate hinzugefügt",
  "affiliates.saved": "Affiliate gespeichert",
  "affiliates.none": "Noch keine Affiliates.",
  "affiliates.affiliate": "Affiliate",
  "affiliates.handle": "Kurzname",
  "affiliates.handleHint": "Teil des Links: Kleinbuchstaben, Ziffern und Bindestriche.",
  "affiliates.percent": "Provision (%)",
  "affiliates.percentHint": "Gilt für künftige Bestellungen. Leer: der Standardsatz des Shops.",
  "affiliates.codes": "Codes",
  "affiliates.codesHint": "Codes bestehender Aktionen, durch Kommas getrennt.",
  "affiliates.rate": "Satz",
  "affiliates.owed": "Offen",
  "affiliates.paidBy": "Auszahlung über",
  "affiliates.notChosen": "Noch nicht gewählt",
  "affiliates.people": "Personen und Codes",

  "commissions.title": "Provisionen",
  "commissions.month": "Monat",
  "commissions.mark": "{count} als bezahlt markieren",
  "commissions.markTitle": "Außerhalb des Shops geleistete Zahlung erfassen",
  "commissions.markText": "Der Affiliate sieht diese Provisionen als bezahlt.",
  "commissions.paymentRef": "Zahlungsreferenz",
  "commissions.marked": "Provisionen als bezahlt markiert",
  "commissions.none": "Keine Provisionen vorhanden.",
  "commissions.choose": "Provision von {name} auswählen",
  "commissions.refund": "Erstattung",
  "commissions.base": "Grundlage",
  "commissions.commission": "Provision",

  "payouts.title": "Auszahlungen",
  "payouts.prepare": "Auszahlungen jetzt vorbereiten",
  "payouts.prepared": "Auszahlungen aus den offenen Beträgen vorbereitet",
  "payouts.approve": "Freigeben und senden",
  "payouts.approved": "Auszahlungen freigegeben und gesendet",
  "payouts.none": "Noch keine Auszahlungen.",
  "payouts.choose": "Auszahlung an {name} auswählen",
  "payouts.provider": "Anbieter",
  "payouts.details": "Details",
  "email.affiliate_sign_in": "Anmeldelink eines Partners",
  "email.affiliate_payout_method_missing": "Auszahlungsart fehlt",
  "email.affiliate_payout_method_changed": "Auszahlungsart geändert",
  "emailValue.provider": "Zahlungsdienst",
  "setting.defaultCommissionRate": "Standardprovision (0,1 = 10 %)",
  "setting.attributionWindowDays": "Tage, die ein Link nach einem Besuch zählt",
  "setting.payoutSchedule": "Auszahlungen",
  "setting.payoutMinimum": "Kleinste Auszahlung",
  "setting.payoutAutomatic": "Auszahlungen ohne Freigabe senden",
  "setting.payoutProviders": "Auszahlungen über (keine: Sie zahlen selbst)",
  "setting.sessionDays": "Tage, die ein Partner angemeldet bleibt",
  "off.title": "Affiliates ausschalten?",
  "off.text":
    "Links und Codes bringen keine Provision mehr. Bereits verdiente Provisionen werden weiterhin bezahlt.",
  "emailGroup.affiliates": "Partner",
};

/** What the shop shows, in German. */
export const shop: TextsLike<typeof en.shop> = {
  "affiliate.welcome": "{name} empfiehlt uns",
  "affiliate.code": "Nutzen Sie den Code {code} für Ihre Bestellung",
  "affiliate.apply": "Code einlösen",
  "affiliate.applied": "Der Code {code} gilt für Ihren Warenkorb",
  "affiliate.shop": "Produkte ansehen",
  "affiliate.signIn": "Affiliate-Anmeldung",
  "affiliate.link": "Ihr Link",
  "affiliate.codes": "Ihre Codes",
  "affiliate.rate": "Ihre Provision: {rate} %",
  "affiliate.totals": "Ihre Provisionen",
  "affiliate.payouts": "Ihre Auszahlungen",
  "affiliate.nothing": "Noch nichts.",
  "affiliate.PENDING": "Wartet auf das Ende der Rückgabefrist",
  "affiliate.APPROVED": "Freigegeben",
  "affiliate.PAID": "Ausgezahlt",
  "affiliate.VOIDED": "Storniert",
  "affiliate.SENT": "Unterwegs",
  "affiliate.FAILED": "Fehlgeschlagen",
  "affiliate.method": "Ihre Auszahlungsart",
  "affiliate.methodReady": "Auszahlung über {provider}",
  "affiliate.methodMissing": "Wählen Sie Ihre Auszahlungsart.",
  "affiliate.payoutEmail": "Ihre E-Mail-Adresse bei {provider}",
  "affiliate.useMethod": "Auszahlung über {provider}",
  "affiliate.signInAgain":
    "Melden Sie sich zu Ihrer Sicherheit erneut an, um Ihre Auszahlungsart zu ändern.",
  "affiliate.footer": "Affiliates",
};

/** What the operators are alerted about, in German. */
export const alerts: TextsLike<typeof en.alerts> = {
  "payoutsToApprove.title": "Affiliate-Auszahlungen warten auf Ihre Freigabe",
  "payoutsToApprove.text": "Bereit unter Affiliates: {count}",
  "payoutFailed.title": "Eine Affiliate-Auszahlung ist fehlgeschlagen",
  "payoutFailed.text": "{id}: {reason}. Die Provisionen kommen in die nächste Auszahlung",
  "affiliateErasure.title": "Ein Affiliate hat die Löschung seiner Daten verlangt",
  "affiliateErasure.text":
    "Zahlen Sie den Saldo aus, dann den Affiliate schließen und anonymisieren",
};

/** The emails, before an operator changes them, in German. */
export const emails: TextsLike<typeof en.emails> = {
  affiliate_sign_in: {
    subject: "Ihr Anmeldelink für den Partnerbereich",
    text: [
      "Öffnen Sie diesen Link, um Ihre Provisionen bei {store_name} zu sehen. Er funktioniert einmal und gilt {valid_minutes} Minuten.",
      "Falls Sie ihn nicht angefordert haben, ignorieren Sie diese E-Mail.",
    ],
    action: "Anmelden",
  },
  affiliate_payout_method_missing: {
    subject: "Wie sollen wir Ihre Provisionen auszahlen?",
    text: [
      "Guten Tag {first_name},",
      "für Sie liegen Provisionen bereit, aber wir wissen nicht, wohin wir sie senden sollen. Wählen Sie Ihre Auszahlungsart; bis dahin bleibt Ihr Guthaben erhalten.",
    ],
    action: "Auszahlungsart wählen",
  },
  affiliate_payout_method_changed: {
    subject: "Ihre Auszahlungsart wurde geändert",
    text: [
      "Guten Tag {first_name},",
      "Ihre Provisionen werden jetzt über {provider} ausgezahlt. Falls diese Änderung nicht von Ihnen stammt, schreiben Sie sofort an {support_email}.",
    ],
  },
};

/** What the store adds to its own pages, once the module is on, in German. */
export const pages: TextsLike<typeof en.pages> = {
  cookies: `- **Affiliates**: der Affiliate, der Sie zu uns geführt hat (\`moduler_ref\`, {{affiliates.attributionWindowDays}} Tage). Ein Affiliate, der sich anmeldet, erhält außerdem das Cookie seiner Sitzung (\`moduler_affiliate\`, {{affiliates.sessionDays}} Tage), das keine Einwilligung erfordert.`,
};

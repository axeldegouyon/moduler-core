import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "code.POSTPONED": "Verschoben",
  "code.SKIPPED": "Übersprungen",
  "code.SUBSCRIPTION": "Ein Abonnement",
  "menu.subscriptions": "Abonnements",

  "productSubscription.title": "Abonnement",
  "productSubscription.none": "Nur einzeln erhältlich.",
  "productSubscription.disabled":
    "Abonnements sind in diesem Shop ausgeschaltet: Schalten Sie sie in den Einstellungen ein.",
  "productSubscription.intervals": "Intervalle in Tagen",
  "productSubscription.intervalsHint":
    "Trennen Sie sie mit Kommas, zum Beispiel 14, 30, 45. Jedes muss länger sein als die Vorankündigung einer Abbuchung ({days} Tage).",

  "subscriptions.none": "Keine Abonnements vorhanden.",
  "subscriptions.customer": "Kunde",
  "subscriptions.every": "Intervall",
  "subscriptions.days": { by: "days", one: "Jeden Tag", other: "Alle {days} Tage" },
  "subscriptions.next": "Nächste Abbuchung",
  "subscriptions.last": "Letzte Lieferung",
  "subscriptions.renewals": "Verlängerungen",
  "subscriptions.cancel": "Abonnement beenden",
  "subscriptions.cancelTitle": "Dieses Abonnement beenden?",
  "subscriptions.cancelText": "Es wird nichts mehr abgebucht, und der Kunde erhält eine E-Mail.",
  "subscriptions.cancelled": "Abonnement beendet",
  "email.subscription_renewal_notice": "Nächste Lieferung",
  "email.subscription_last_delivery": "Letzte Lieferung",
  "email.subscription_payment_failed": "Zahlung fehlgeschlagen",
  "email.subscription_paused": "Abonnement pausiert",
  "email.subscription_postponed": "Lieferung verschoben",
  "email.subscription_cancelled": "Abonnement gekündigt",
  "email.subscription_unavailable": "Produkt nicht mehr im Verkauf",
  "emailValue.renewal_on": "Datum der nächsten Zahlung",
  "emailValue.amount_text": "Abgebuchter Betrag",
  "setting.discountPercent": "Rabatt (%)",
  "setting.noticeDays": "Tage zwischen Ankündigung und Abbuchung",
  "setting.postponeDays": "Wartetage einer Lieferung ohne Lagerbestand",
  "setting.retryAttempts": "Zahlungsversuche",
  "setting.retryDays": "Tage, über die die Zahlung wiederholt wird",
  "setting.mandateVersion": "Version des Zustimmungstextes",
  "setting.linkDays": "Abonnement (Tage)",
  "emailGroup.subscriptions": "Abonnements",
  "productSubscription.subscribers": "Abonnements",
  "off.title": "Abonnements ausschalten?",
  "off.text":
    "Solange sie ausgeschaltet sind, wird niemandem etwas berechnet und nichts verlängert. Danach laufen sie weiter.",
};

/** What the shop shows, in German. */
export const shop: TextsLike<typeof en.shop> = {
  "subscription.next": "Nächste Abbuchung am {date}: {amount}",
  "subscription.last":
    "Dies ist die letzte Lieferung: Wir bieten dieses Abonnement in diesem Intervall nicht mehr an.",
  "subscription.keep": "Wählen Sie ein anderes Intervall, um es zu behalten.",
  "subscription.every": "Lieferintervall",
  "subscription.days": { by: "days", one: "{days} Tag", other: "{days} Tage" },
  "subscription.skip": "Nächste Lieferung auslassen",
  "subscription.pause": "Pausieren",
  "subscription.resume": "Fortsetzen",
  "subscription.cancel": "Vertrag hier kündigen",
  "subscription.cancelConfirm": "Jetzt kündigen",
  "subscription.ACTIVE": "Aktiv",
  "subscription.PAUSED": "Pausiert",
  "subscription.CANCELLED": "Gekündigt",
  "subscription.pay": "Jetzt bezahlen",
  "subscription.paid": "Zahlung erhalten. Vielen Dank.",
  "subscription.manage": "Karte, Adresse oder Menge ändern",
  "subscription.invalid":
    "Dieser Link ist abgelaufen. Melden Sie sich an, um Ihr Abonnement zu verwalten.",
  "subscription.address": "Liefern an",
  "subscription.card": "Bezahlen mit",
  "subscription.saved": "Ihr Abonnement ist auf dem neuesten Stand.",
  "subscribe.once": "Einmaliger Kauf",
  "subscribe.title": "Abonnieren",
  "subscribe.save": "Abonnieren und {percent} % sparen",
  "subscribe.every": { by: "days", one: "Jeden Tag", other: "Alle {days} Tage" },
  "subscribe.info": {
    by: "days",
    one: "{price}, jeden Tag abgebucht. Jederzeit online aussetzen, pausieren oder kündigen.",
    other:
      "{price}, alle {days} Tage abgebucht. Jederzeit online aussetzen, pausieren oder kündigen.",
  },
  "subscribe.signIn": "Zum Abonnieren anmelden",
  "subscription.each": {
    by: "days",
    one: "Abonnement, jeden Tag",
    other: "Abonnement, alle {days} Tage",
  },
  "subscribe.agreement": {
    by: "days",
    one: "Ich ermächtige {store}, diese Karte jeden Tag mit {amount} zu belasten, bis ich online kündige. Die nächste Abbuchung erfolgt am {date}.",
    other:
      "Ich ermächtige {store}, diese Karte alle {days} Tage mit {amount} zu belasten, bis ich online kündige. Die nächste Abbuchung erfolgt am {date}.",
  },
  "subscribe.agreementNeeded": "Stimmen Sie den automatischen Abbuchungen zu, um zu abonnieren.",
  "subscription.title": "Ihre Abonnements",
  "subscription.none": "Keine Abonnements.",
};

/** What the operators are alerted about, in German. */
export const alerts: TextsLike<typeof en.alerts> = {
  "renewalPostponed.title": "Eine Abonnementverlängerung wurde verschoben",
  "renewalPostponed.text": "{id} auf den {date}: {error}",
};

/** The emails, before an operator changes them, in German. */
export const emails: TextsLike<typeof en.emails> = {
  subscription_renewal_notice: {
    subject: "Ihre nächste Lieferung am {renewal_on}",
    text: [
      "Guten Tag {first_name},",
      "am {renewal_on} buchen wir {amount_text} von Ihrer gespeicherten Karte ab und versenden die unten aufgeführten Artikel.",
      "Bis dahin können Sie diese Lieferung auslassen, Ihr Abonnement ändern oder kündigen.",
    ],
    action: "Abonnement verwalten",
  },
  subscription_last_delivery: {
    subject: "Ihre letzte Lieferung am {renewal_on}",
    text: [
      "Guten Tag {first_name},",
      "am {renewal_on} buchen wir {amount_text} von Ihrer gespeicherten Karte ab und versenden die unten aufgeführten Artikel.",
      "Dies ist die letzte Lieferung Ihres Abonnements, da wir es in diesem Intervall nicht mehr anbieten. Danach endet es automatisch, und es wird nichts mehr abgebucht.",
      "Bis dahin können Sie es kündigen oder behalten, indem Sie ein anderes Intervall wählen, falls das Produkt noch eines anbietet.",
    ],
    action: "Abonnement verwalten",
  },
  subscription_payment_failed: {
    subject: "Ihre Zahlung ist fehlgeschlagen",
    text: [
      "Guten Tag {first_name},",
      "wir konnten {amount_text} für Ihr Abonnement nicht abbuchen. Bestätigen Sie die Zahlung oder verwenden Sie eine andere Karte; wir versuchen es in einigen Tagen erneut.",
    ],
    action: "Bezahlen oder Karte ändern",
  },
  subscription_paused: {
    subject: "Ihr Abonnement ist pausiert",
    text: [
      "Guten Tag {first_name},",
      "wir konnten Ihre Karte auch nach mehreren Versuchen nicht belasten, daher ist Ihr Abonnement pausiert. Es wird nichts abgebucht oder versandt, bis Sie es fortsetzen.",
    ],
    action: "Abonnement fortsetzen",
  },
  subscription_postponed: {
    subject: "Ihre nächste Lieferung wurde verschoben",
    text: [
      "Guten Tag {first_name},",
      "wir können Ihre nächste Lieferung derzeit nicht versenden, daher wurde nichts abgebucht. Wir versuchen es am {renewal_on} erneut.",
    ],
    action: "Abonnement verwalten",
  },
  subscription_cancelled: {
    subject: "Ihr Abonnement ist gekündigt",
    text: [
      "Guten Tag {first_name},",
      "Ihr Abonnement ist gekündigt. Es wird nichts mehr abgebucht.",
    ],
    action: "Abonnement ansehen",
  },
  subscription_unavailable: {
    subject: "Ihr Abonnement ist beendet",
    text: [
      "Guten Tag {first_name},",
      "wir verkaufen das folgende Produkt nicht mehr, daher ist Ihr Abonnement beendet. Es wird nichts mehr abgebucht.",
    ],
    action: "Abonnement ansehen",
  },
};

/** What the store adds to its own pages, once the module is on, in German. */
export const pages: TextsLike<typeof en.pages> = {
  terms: `## Abonnements

Dieser Abschnitt gilt für Produkte, die im Abonnement verkauft werden.

- **Bestellung.** Sie wählen, wie oft ein Produkt geliefert wird, aus den Intervallen auf seiner Seite. Vor der Zahlung sehen Sie den Preis, das Intervall und den Gesamtbetrag der nächsten Lieferungen und stimmen den automatischen Zahlungen zu.
- **Zahlung.** Die erste Lieferung bezahlen Sie mit Ihrer Bestellung. Jede weitere wird an ihrem Datum von Ihrer gespeicherten Karte abgebucht. Betrag und Datum teilen wir Ihnen mindestens {{subscriptions.noticeDays}} Tage vorher per E-Mail mit. Ein höherer Betrag wird nie abgebucht, ohne dass wir Sie vorher informiert haben.
- **Änderungen.** In Ihrem [Konto](/account) oder über den Link in unseren E-Mails können Sie eine Lieferung auslassen oder kündigen. In Ihrem Konto können Sie das Abonnement außerdem pausieren oder Intervall, Menge, Adresse und Karte ändern.
- **Laufzeit.** Das Abonnement hat keine Mindestlaufzeit. Sie können es jederzeit kostenlos online kündigen: Danach wird nichts mehr abgebucht.
- **Abgelehnte Zahlung.** Wir versuchen es {{subscriptions.retryAttempts}}-mal innerhalb von {{subscriptions.retryDays}} Tagen, danach wird das Abonnement pausiert. Ohne Zahlung wird nichts versendet.
- **Produkt nicht verfügbar.** Die Lieferung wird um {{subscriptions.postponeDays}} Tage verschoben, und in der Zwischenzeit wird nichts abgebucht.
- **Ende eines Angebots.** Wenn wir ein Produkt nicht mehr im Abonnement oder nicht mehr in Ihrem Intervall anbieten, erhalten Sie noch eine Lieferung; danach endet Ihr Abonnement automatisch. Wir informieren Sie per E-Mail. Sie können es behalten, indem Sie ein anderes Intervall wählen, falls das Produkt noch eines anbietet.
- **Widerruf.** Das Widerrufsrecht gilt für Ihr Abonnement und für die Produkte, die Sie erhalten, wie oben beschrieben.`,
};

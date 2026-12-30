import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "menu.reviews": "Bewertungen",

  "reviews.rules":
    "Veröffentlichen Sie ehrliche Bewertungen unabhängig von der Note. Lehnen Sie nur ab, was gegen die veröffentlichten Regeln verstößt: Beleidigungen, personenbezogene Daten, Spam oder Bewertungen von etwas anderem.",
  "reviews.none": "Keine Bewertungen vorhanden.",
  "reviews.rating": "Note",
  "reviews.review": "Bewertung",
  "reviews.photos": "Fotos",
  "reviews.photo": "Vom Kunden gesendet",
  "reviews.publish": "Veröffentlichen",
  "reviews.published": "Bewertung veröffentlicht",
  "reviews.reject": "Ablehnen",
  "reviews.rejected": "Bewertung abgelehnt",
  "reviews.deleteTitle": "Diese Bewertung löschen?",
  "reviews.deleteText": "Die Bewertung und ihre Fotos werden endgültig gelöscht.",
  "reviews.deleted": "Bewertung gelöscht",
  "setting.askAfterDays":
    "Tage zwischen der Lieferung und der E-Mail, die um eine Bewertung bittet",
  "setting.linkDays": "Tage, an denen der Link dieser E-Mail funktioniert",
};

/** What the shop shows, in German. */
export const shop: TextsLike<typeof en.shop> = {
  "reviews.title": "Kundenbewertungen",
  "reviews.count": { by: "count", one: "{count} Bewertung", other: "{count} Bewertungen" },
  "reviews.rating": "{rating} von 5",
  "reviews.none": "Noch keine Bewertungen.",
  "reviews.more": "Mehr Bewertungen anzeigen",
  "reviews.photo": "Foto von {name}",
  "reviews.verified": "Nur Kunden, die das Produkt erhalten haben, können es bewerten.",
  "reviews.formTitle": "Teilen Sie Ihre Erfahrung",
  "reviews.yourRating": "Ihre Note",
  "reviews.yourTitle": "Titel",
  "reviews.yourReview": "Ihre Bewertung",
  "reviews.displayName": "Name, der mit Ihrer Bewertung angezeigt wird",
  "reviews.photos": "Fotos (höchstens 3)",
  "reviews.consent":
    "Ich bin damit einverstanden, dass meine Bewertung, mein Name und meine Fotos auf dieser Website veröffentlicht werden.",
  "reviews.send": "Bewertung senden",
  "reviews.sent":
    "Vielen Dank. Ihre Bewertung wird veröffentlicht, sobald wir geprüft haben, dass sie unseren Regeln entspricht.",
  "reviews.invalid": "Dieser Link ist abgelaufen oder wurde bereits verwendet.",
  "reviews.tooManyPhotos": "Wählen Sie höchstens 3 Fotos mit je 5 MB.",
};

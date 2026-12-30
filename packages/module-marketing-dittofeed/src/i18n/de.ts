import type { TextsLike } from "@moduler/sdk";
import type * as en from "./en.ts";

/** The first emails of the campaigns, in German. */
export const campaigns: TextsLike<typeof en.campaigns> = {
  cart_abandoned: [
    {
      subject: "Ihr Warenkorb wartet auf Sie",
      text: ["Sie haben Artikel in Ihrem Warenkorb gelassen. Sie sind noch da."],
      action: "Zurück zum Warenkorb",
    },
    {
      subject: "Überlegen Sie noch?",
      text: [
        "Ihr Warenkorb ist noch geöffnet. Wenn Sie vor der Bestellung eine Frage haben, antworten Sie auf diese E-Mail.",
      ],
      action: "Zurück zum Warenkorb",
    },
    {
      subject: "Ein Angebot für Ihren Warenkorb",
      text: [
        "Verwenden Sie den Code {coupon_code} für Ihren Warenkorb. Er kann einmal eingelöst werden.",
      ],
      action: "Code einlösen",
    },
  ],
  browse_abandoned: {
    subject: "Haben Sie gefunden, was Sie suchen?",
    text: [
      "Sie haben sich kürzlich unsere Produkte angesehen. Falls Sie unsicher sind, antworten Sie auf diese E-Mail: Wir helfen gern.",
    ],
    action: "Zum Shop",
  },
  how_to_use: {
    subject: "Erste Schritte mit Ihrer Bestellung",
    text: ["Beschreiben Sie hier, wie die Produkte des Shops verwendet werden."],
    action: "Zum Shop",
  },
  review_request: {
    subject: "Wie gefällt Ihnen Ihre Bestellung?",
    text: [
      "Sie haben Ihre Bestellung schon eine Weile. Ihre Meinung, gut oder schlecht, hilft anderen Kunden bei der Auswahl.",
    ],
    action: "Bewertung schreiben",
  },
  cross_sell: {
    subject: "Zeit für eine neue Bestellung?",
    text: [
      "Vielleicht geht Ihre letzte Bestellung zur Neige. Dieselben Artikel können Sie mit wenigen Klicks erneut bestellen.",
    ],
    action: "Zum Shop",
  },
  customer_inactive: [
    {
      subject: "Wir haben uns lange nicht gesehen",
      text: ["Sie waren schon länger nicht mehr bei uns. Das ist neu im Shop."],
      action: "Zum Shop",
    },
    {
      subject: "Ein Code für Ihre nächste Bestellung",
      text: [
        "Verwenden Sie den Code {coupon_code} für Ihre nächste Bestellung. Er kann einmal eingelöst werden.",
      ],
      action: "Code einlösen",
    },
  ],
};

/** What the admin shows, in German. */
export const admin: TextsLike<typeof en.admin> = {
  "setting.adminKey": "Admin-Schlüssel",
  "setting.marketingGroupId": "ID der Abonnementgruppe (eine neue UUID)",
  "setting.url": "Adresse",
  "setting.workspaceId": "Workspace-ID",
  "setting.writeKey": "Schreibschlüssel",
};

/** The end of each campaign. */
export const labels: TextsLike<typeof en.labels> = { unsubscribe: "Abmelden" };

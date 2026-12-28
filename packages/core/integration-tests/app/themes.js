const { plainLayout } = require("@moduler/core/services/emails/plain-layout");

const texts = {
  "home.title": "Sample things",
  "home.description": "All of them",
  "home.lead": "Back in {days} days",
  "articles.title": "Articles",
  "articles.description": "News",
};

/** The theme of the sample store: its texts, a place for a picture, and plain emails. */
const linen = {
  emailLayout: plainLayout,
  content: {
    texts: { en: texts, fr: { ...texts, "home.lead": "Retour en {days} jours" } },
    pictures: ["home.hero"],
  },
};

/** Another theme, with a text and a picture that only it has. */
const slate = {
  emailLayout: plainLayout,
  content: { texts: { en: { ...texts, "slate.note": "Slate" } }, pictures: ["slate.cover"] },
  install: ({ data }) => data.add(),
  remove: ({ data }) => data.remove(),
};

module.exports = { linen, slate };

import type { CoreOptions } from "../../packages/core/src/index.js";
import { plainLayout } from "../../packages/core/src/testing.js";

const TEXTS = {
  "home.title": "Sample things",
  "home.description": "All of them",
  "home.lead": "Back in {days} days",
  "articles.title": "Articles",
  "articles.description": "News",
};

/** Two themes: `linen`, in two languages, and `slate`, which has a text and a picture of its own. */
export const THEMES = {
  linen: {
    emailLayout: plainLayout,
    content: {
      texts: { en: TEXTS, fr: { ...TEXTS, "home.lead": "Retour en {days} jours" } },
      pictures: ["home.hero"],
    },
  },
  slate: {
    emailLayout: plainLayout,
    content: { texts: { en: { ...TEXTS, "slate.note": "Slate" } }, pictures: ["slate.cover"] },
    install: ({ data }) => data.add(),
    remove: ({ data }) => data.remove(),
  },
} satisfies NonNullable<CoreOptions["themes"]>;

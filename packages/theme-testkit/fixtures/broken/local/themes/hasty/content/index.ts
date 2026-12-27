import type { ThemeContent } from "@modulerjs/config/theme";
import plain from "../../../../../complete/local/themes/plain/content/index.js";

/** Forgets a text in French. */
export default {
  ...plain,
  texts: { ...plain.texts, fr: { ...plain.texts.en, "home.title": "" } },
} satisfies ThemeContent;

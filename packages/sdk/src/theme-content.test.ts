import { describe, expect, it } from "vitest";
import {
  placeholdersIn,
  type ThemeContent,
  themeContentProblems,
  themeTexts,
} from "./theme-content.js";

const base = {
  "home.title": "Lamps",
  "home.description": "All lamps",
  "articles.title": "Articles",
  "articles.description": "News",
  "product.back": "Back in {days} days",
};
const content = (texts: object): ThemeContent => ({
  texts: { en: base, ...texts } as ThemeContent["texts"],
  pictures: [],
});

describe("the texts of a theme", () => {
  it("are those of the language, then in English", () => {
    const own = content({ fr: { ...base, "home.title": "Lampes" } });
    expect(themeTexts(own, "fr-BE")["home.title"]).toBe("Lampes");
    expect(themeTexts(own, "it")["home.title"]).toBe("Lamps");
    expect(themeContentProblems(own)).toEqual([]);
  });

  it("say what is missing, unknown, or lost in a translation", () => {
    const own = content({
      fr: { ...base, "home.title": " ", "product.back": "Retour", typo: "?" },
    });
    expect(themeContentProblems(own)).toEqual([
      'fr: "home.title" has no text',
      'fr: "product.back" must show {days}',
      'fr: "typo" is not a text in English',
    ]);
  });

  it("name each value once", () => {
    expect(placeholdersIn("{a} and {b}, then {a}")).toEqual(["a", "b"]);
  });
});

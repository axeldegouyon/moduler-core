import { describe, expect, it } from "vitest";
import type { StoreConfig } from "./settings/index.js";
import {
  fillPageSettings,
  isPath,
  mediaInPage,
  partsOfPage,
  pathFromTitle,
  unknownPageSettings,
} from "./pages.js";

describe("pathFromTitle", () => {
  it.each([
    ["Où est ma commande ?", "ou-est-ma-commande"],
    ["Größe & Maße", "grosse-masse"],
    ["  L’été à la mer!  ", "l-ete-a-la-mer"],
    ["10 idées (2026)", "10-idees-2026"],
    ["茶碗", ""],
  ])("writes %s in plain letters", (title, path) => {
    expect(pathFromTitle(title)).toBe(path);
  });

  it("cuts a long title between two words", () => {
    const path = pathFromTitle("a very long title ".repeat(10));
    expect(path.length).toBeLessThanOrEqual(80);
    expect(path).toMatch(/(long|title|very|a)$/);
    expect(pathFromTitle("x".repeat(200))).toHaveLength(80);
  });
});

describe("isPath", () => {
  it("refuses what is not one plain word, or several with hyphens", () => {
    expect(isPath("our-story")).toBe(true);
    for (const path of ["", "../x", "a b", "A", "-a", "a/b", "a--b", "x".repeat(81)]) {
      expect(isPath(path)).toBe(false);
    }
  });
});

describe("what a page shows", () => {
  const config = { modules: [] } as unknown as StoreConfig;

  it("fills in the settings it may show and names the others", () => {
    const text = "You have {{ returns.windowDays }} days, {{security.adminPasswordLength}}.";
    expect(fillPageSettings(text, (key) => `<${key}>`)).toBe(
      "You have <returns.windowDays> days, <security.adminPasswordLength>.",
    );
    expect(unknownPageSettings(text, config)).toEqual(["security.adminPasswordLength"]);
  });

  it("splits the text where it shows products", () => {
    expect(partsOfPage("Before\n\n {{ products: oak-lamps }} \nAfter {{products:x}}")).toEqual([
      { text: "Before\n\n" },
      { category: "oak-lamps" },
      { text: "\nAfter {{products:x}}" },
    ]);
    expect(unknownPageSettings("{{products:lamps}}\n{{products lamps}}", config)).toEqual([
      "products lamps",
    ]);
  });

  it("lists each picture once", () => {
    expect(mediaInPage("![a](media:m_1) ![b](media:m_2 'x') ![](media:m_1) media:m_3")).toEqual([
      "m_1",
      "m_2",
    ]);
  });
});
